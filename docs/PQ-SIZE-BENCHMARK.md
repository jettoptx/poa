# ML-DSA-65 vs ML-DSA-87: size note (DRAFT, local research)

> Status: **research note, not shipped, no keys kept, no chain access.**
> Answers the open "65 or 87 for votes?" question with numbers only. It is
> not a recommendation that poa is or will be post-quantum secure.

## 1. Sizes

Sources: **FIPS 204 (NIST, Aug 2024), Table 2** "Sizes (in bytes) of keys
and signatures of ML-DSA"; **RFC 8032** for Ed25519. Public-key and signature
sizes were also **measured** on the review box on 2026-12-08 with
`node bench/mldsa-sizes.mjs` (Node v24.22.1, OpenSSL 3.5.9, 196-byte message
= `ClaimBodyV1`); measured values matched the spec exactly.

| Scheme | NIST category | Public key | Private key | Signature | Measured pk / sig |
|---|---:|---:|---:|---:|---|
| Ed25519 | classical | 32 | 32 (seed) | 64 | 32 / 64 ✔ |
| ML-DSA-44 | 2 | 1,312 | 2,560 | 2,420 | 1,312 / 2,420 ✔ |
| **ML-DSA-65** | 3 | **1,952** | 4,032 | **3,309** | 1,952 / 3,309 ✔ |
| **ML-DSA-87** | 5 | **2,592** | 4,896 | **4,627** | 2,592 / 4,627 ✔ |

Private-key sizes are from FIPS 204 Table 2 (not measured; the probe does
not export private keys).

Indicative single-thread timings from the same run (200 iterations,
OpenSSL via Node, one VM, not a rigorous benchmark): sign ≈ 0.86 ms (65) vs
≈ 0.97 ms (87); verify ≈ 0.18 ms (65) vs ≈ 0.26 ms (87); Ed25519 verify
≈ 0.10 ms.

## 2. Against the Solana transaction limit (1,232 bytes)

A Solana transaction must fit in one packet: `PACKET_DATA_SIZE` = 1,232
bytes (1,280 IPv6 MTU − 40 IPv6 header − 8 fragment header; Solana docs,
"Transactions", size limit). A transaction already spends 64 bytes per
Ed25519 signature, a 32-byte recent blockhash, a 3-byte header and 32 bytes
per account key.

| Item | ML-DSA-65 | ML-DSA-87 | Fits in one tx? |
|---|---:|---:|---|
| Signature alone | 3,309 (2.7× limit) | 4,627 (3.8× limit) | **No** |
| Public key alone | 1,952 (1.6× limit) | 2,592 (2.1× limit) | **No** |
| Hybrid claim envelope (`SIGNED-CLAIM-SPEC.md` §5) | 3,640 | 4,958 | **No** |

Rough chunking estimate (assumes ~1,000 usable instruction-data bytes per
transaction after one signer, blockhash, ~3 accounts and framing): a single
ML-DSA-65 signature needs ≈ 4 transactions and ML-DSA-87 ≈ 5, before any
verification compute. There is no ML-DSA syscall or precompile in the
Solana runtime today, so on-chain verification of either is out of scope for
these programs (see `docs/THREAT-MODEL-PQ.md` §2). This supports keeping
the claim **off-chain** and anchoring at most a 32-byte digest on-chain.

## 3. Against the stdb vote database

From the `jettchat-module` `dao_vote` table (`jettoptx/core` @ `267f4ce`) and
the existing shadow-table design note on the box
(`/workspace/pqc-2026-12/MLDSA87-SHADOW-DESIGN.md`): a current `dao_vote`
row is ≈ 0.25 KB (base64 Ed25519 signature plus fields). Adding one ML-DSA
signature per vote row, with ≈ 250 B of fields/length prefixes:

| Per vote row | ML-DSA-65 | ML-DSA-87 |
|---|---:|---:|
| Raw signature | 3,309 B | 4,627 B |
| Shadow row (sig + ~250 B) | ≈ 3.56 KB | ≈ 4.88 KB |
| × 1,000 votes | ≈ 3.6 MB | ≈ 4.9 MB |
| × 10,000 votes | ≈ 35.6 MB | ≈ 48.8 MB |
| Signer key row (once per key, by key id) | ≈ 1.95 KB + fields | ≈ 2.59 KB + fields |
| Reducer payload if sent as hex in SATS-JSON | ≈ 6.6 KB | ≈ 9.3 KB |

Difference per 10,000 votes: ≈ 13 MB (87 is ≈ 1.4× the size of 65). Storing
only `SHA-256(signature)` plus the verify verdict cuts either to ≈ 0.3 KB per
row, at the cost of not being able to re-verify later.

## 4. Reading the numbers

- Neither parameter set fits a Solana transaction; that decision does not
  depend on 65 vs 87.
- In stdb, 87 costs ≈ 1.3 KB more per signed row than 65. At the
  10k-vote scale that is tens of MB, not a blocker for either.
- 87 is NIST category 5, 65 is category 3. The choice is a policy call for
  Josh; this note only provides sizes.
