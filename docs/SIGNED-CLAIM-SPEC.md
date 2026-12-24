# Off-chain signed claim: byte layout (DRAFT, spec only)

> Status: **research draft, not shipped, no keys, no implementation.**
> Purpose: fix a byte layout for a future gaze-binding claim that jettauth
> and core could dual-sign (Ed25519 + ML-DSA-87) **off-chain**. Nothing here
> changes the on-chain programs, their account layouts, `declare_id!`, or
> the IDL. The Rust type in `programs/jtx-optx-devnet-poa-trustjoe/src/pq_claim.rs`
> (feature `pq-claim`, default OFF) mirrors this layout and verifies nothing.

## 1. Goals

- **Domain separation.** A claim can never be confused with a Solana
  transaction, another JETT message type, or another version of itself.
- **Crypto agility.** `alg_id` names the signature suite; adding or
  retiring a scheme is a version or suite change, not a format change.
- **Binding.** The claim binds the two opaque hashes the programs already
  store to a subject wallet, a handshake id, a cluster, a time and a nonce
  (closes gaps T2/T3 in `docs/THREAT-MODEL-PQ.md` at the off-chain layer).
- **Fixed size body.** No variable-length fields in the signed body.

## 2. Claim body (`ClaimBodyV1`, 196 bytes, all integers little-endian)

| Offset | Size | Field | Type | Notes |
|---:|---:|---|---|---|
| 0 | 8 | `magic` | bytes | ASCII `JTXCLAIM` |
| 8 | 1 | `version` | u8 | `0x01` for this layout |
| 9 | 1 | `alg_id` | u8 | Signature suite, see §3 |
| 10 | 2 | `flags` | u16 | Reserved, MUST be `0` in v1 |
| 12 | 32 | `tensor_hash` | [u8;32] | SHA-256 of the AGT tensor encoding (same value submitted as `gaze_tensor_hash` / `tensor_hash`) |
| 44 | 32 | `biometric_proof_hash` | [u8;32] | SHA-256 of the off-chain biometric proof (same value as `biometric_proof_hash`) |
| 76 | 8 | `timestamp` | i64 | Unix seconds at signing |
| 84 | 16 | `nonce` | [u8;16] | 128-bit CSPRNG output, unique per claim |
| 100 | 32 | `subject` | [u8;32] | Solana wallet public key the claim is about |
| 132 | 32 | `handshake_id` | [u8;32] | Matches the PoA Trust `handshake_id` |
| 164 | 32 | `cluster_id` | [u8;32] | Genesis hash of the target cluster, read from config (env), never hardcoded |
| **196** | | | | end of body |

The first six fields are the ones in the original brief (version, alg-id,
hash(tensor), hash(biometric proof), timestamp, nonce). `subject`,
`handshake_id` and `cluster_id` are added so a claim cannot be replayed for
another wallet, handshake or cluster.

## 3. `alg_id` registry (v1)

| Value | Suite | Status |
|---|---|---|
| `0x00` | reserved / invalid | MUST reject |
| `0x01` | Ed25519 (RFC 8032, pure) | classical only, testing |
| `0x02` | ML-DSA-65 (FIPS 204) | research |
| `0x03` | ML-DSA-87 (FIPS 204) | research |
| `0x10` | Hybrid: Ed25519 **and** ML-DSA-87, both required | target for jettauth/core |
| `0x11` | Hybrid: Ed25519 **and** ML-DSA-65, both required | alternative pending the size note |
| other | unassigned | MUST reject |

## 4. What gets signed

Let `BODY` be the 196 bytes above and `CTX` the ASCII string
`JETT-POA-CLAIM/v1` (17 bytes).

- **Ed25519:** sign `M_ed = u8(len(CTX)) ‖ CTX ‖ BODY` (pure Ed25519, no prehash).
- **ML-DSA-65/87:** sign `BODY` with FIPS 204 `ML-DSA.Sign(sk, BODY, ctx = CTX)`
  (pure mode, the context string carries the domain tag).
- **Hybrid suites:** both signatures are over the same `BODY` with the same
  `CTX`, and a verifier MUST accept only if **both** verify. No
  "either-or" mode.

Claim digest (for logs or an optional future on-chain anchor in an existing
32-byte hash field):
`claim_digest = SHA-256("JETT-POA-CLAIM/v1/digest" ‖ BODY)`.

## 5. Envelope (`SignedClaimV1`)

```
BODY              196 bytes
sig_count         u8                 (1 for single suites, 2 for hybrid)
repeat sig_count:
  sig_alg         u8                 (0x01 Ed25519, 0x02 ML-DSA-65, 0x03 ML-DSA-87)
  key_id          [u8;32]            SHA-256 of the signer's encoded public key
  sig_len         u16                MUST equal the fixed size for sig_alg
  sig             sig_len bytes
```

Public keys are not carried; verifiers resolve `key_id` against a key
registry held in jettauth/core config.

| Suite | Signature bytes | Envelope size |
|---|---:|---:|
| `0x01` Ed25519 | 64 | 196 + 1 + (35 + 64) = **296** |
| `0x02` ML-DSA-65 | 3,309 | 196 + 1 + (35 + 3,309) = **3,541** |
| `0x03` ML-DSA-87 | 4,627 | 196 + 1 + (35 + 4,627) = **4,859** |
| `0x10` Ed25519 + ML-DSA-87 | 64 + 4,627 | 196 + 1 + 99 + 4,662 = **4,958** |
| `0x11` Ed25519 + ML-DSA-65 | 64 + 3,309 | 196 + 1 + 99 + 3,344 = **3,640** |

Signature sizes are from FIPS 204 Table 2 and RFC 8032; see
`docs/PQ-SIZE-BENCHMARK.md`.

## 6. Verifier rules (off-chain)

1. `magic == "JTXCLAIM"`, `version == 1`, `flags == 0`, `alg_id` assigned.
2. Envelope signatures match the suite exactly (count, algs, lengths).
3. Every signature verifies with the stated `CTX`.
4. `cluster_id` equals the configured cluster.
5. `|now - timestamp| <= CLAIM_MAX_SKEW_SECONDS` (config, env-driven).
6. `(subject, nonce)` not seen before within the retention window
   (nonce cache in jettauth/core); reject replays.
7. `subject` equals the wallet that later signs the Solana transaction, and
   `handshake_id`, `tensor_hash`, `biometric_proof_hash` equal the values
   submitted on-chain.

## 7. Non-goals

- No on-chain verification of either signature.
- No key generation, storage or rotation design (separate document).
- No statement that this provides post-quantum security for poa as a whole;
  on-chain authority remains the Solana signer and the upgrade authority.
