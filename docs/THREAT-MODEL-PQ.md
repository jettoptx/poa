# Threat model and crypto-agility notes (DRAFT, research only)

> Status: **draft for internal review, not shipped, not a security claim.**
> Nothing here states that poa is post-quantum (PQ) secure. It records what
> the programs on `main` (baseline `b78ac5b`) actually bind today, what they do
> not bind, and where a future off-chain signed claim could sit.

## 1. Scope

| In scope | Out of scope |
|---|---|
| `programs/jtx-optx-devnet-poa-trustjoe` (PoA Trust): `initiate_handshake` → `submit_gaze_attestation` → `submit_compute_proof` → `finalize_attestation` → `mint_optx`, plus `revoke_attestation`, `close_handshake`, `set_paused` | Off-chain gaze engine, AARON node internals, jettauth/core services |
| `programs/jett-vault`: `create_agt_attestation`, `aaron_audit` / `refresh_aaron_audit`, `mint_optx`, `set_subscription` (deprecated stub), `set_paused` (2-of-3), `revoke_attestation`, `link_attestation` | Token economics, pricing, staking tiers (see `docs/TOKENOMICS.md`) |
| The role of the Solana transaction signer and the upgrade authority | Key custody procedures (handled outside this repo) |

## 2. Where security comes from on-chain today

1. **The Solana transaction signer (Ed25519).** Every state-changing
   instruction is authorised by an Anchor `Signer<'info>` plus a constraint
   (`handshake.initiator == user`, `user_entropy.owner == user`,
   `protocol_config.authority`, `vault_config.authority`, or membership in
   `vault_config.multisig_signers`).
2. **PDA derivation.** Seeds bind accounts to a wallet and an id, e.g.
   `["handshake", initiator, handshake_id]`,
   `["attestation", owner, handshake_id]`, `["user-entropy", owner]`,
   `["agt_attestation", owner]`, `["aaron_audit", agt_attestation]`.
   Anchor `init` on a PDA can only succeed once per seed set.
3. **The program upgrade authority and Squads.** Whoever controls the BPF
   upgrade authority can replace all of the logic above. In practice the
   on-chain trust root is therefore "Solana signer + upgrade authority
   (intended to be the Squads multisig)". Any statement about the
   programs' security is conditional on that authority. The current
   authority state per program is a separate, open item and is not
   restated here.

**There is no on-chain signature-algorithm slot.** No account stores an
`alg_id`, a public key for a non-Solana scheme, or a signature. The programs
never verify any signature themselves beyond what the Solana runtime already
did for the transaction signers. Moving to a PQ scheme on-chain is therefore
a Solana / Squads roadmap question, not something these programs can opt into
by a config change.

## 3. What the hashes are

All "proof" inputs are **caller-supplied opaque 32-byte values**:

| Field | Supplied by | Checked on-chain? |
|---|---|---|
| `Handshake.gaze_tensor_hash` (`submit_gaze_attestation`) | the handshake initiator | No. Only `duration_cs >= gaze_threshold` and `0 < gaze_entropy <= 1e9` |
| `Handshake.compute_proof_hash` (`submit_compute_proof`) | the handshake initiator | No. Only `difficulty >= compute_difficulty_min` and `0 < compute_entropy <= 1e9` |
| `Attestation.combined_hash` (`finalize_attestation`) | computed | It is the **concatenation** `gaze_tensor_hash ‖ compute_proof_hash` (64 bytes), not a hash |
| `AgtAttestation.tensor_hash` (vault) | computed | `sha256(w0_le ‖ w1_le ‖ w2_le ‖ dual_key_le)` from caller-supplied tensor and seed |
| `AgtAttestation.biometric_proof_hash` | the AGT owner | No |
| `AgtAttestation.attestation_hash` | computed | `sha256(tensor_hash ‖ biometric_proof_hash)`, no domain tag |
| `AaronAuditAccount.audit_hash`, `audit_notes_hash` | an `aaron_operator` that is in `multisig_signers` | Membership only; contents opaque |

SHA-256 preimage and collision resistance is not the limiting factor here;
the limiting factor is that the inputs are self-reported.

## 4. What `finalize_attestation` binds

On success it binds, in a PDA that can only be created once:

- the **owner** (the signing wallet) and the **handshake_id** (PDA seeds of `Attestation`);
- the two opaque hashes and their concatenation;
- `combined_entropy = gaze_entropy + compute_entropy` (checked add);
- `difficulty_level`, `device_type`, `created_at` (cluster clock);
- an OPTX allowance credited to `UserEntropy`:
  `(gaze_entropy + compute_entropy) * difficulty * optx_per_entropy / 1000` (u128, checked);
- `handshake.finalized = true` and `handshake.claimed = true`.

Guards that run: not paused, not already finalized, not already claimed,
not expired (`now < expires_at`, 1 hour from initiate), both halves submitted,
`handshake.initiator == user`, `user_entropy.owner == user`.

## 5. What it does NOT bind (findings for review)

| # | Gap | Effect | Severity (draft) |
|---|---|---|---|
| T1 | No attester signature. The same wallet that benefits supplies the gaze hash, compute hash, duration, difficulty and both entropy values. | Any wallet can self-attest and earn allowance up to the per-field caps. "Proof of attention" is not enforced on-chain in the PoA Trust program. | High (design) |
| T2 | No binding between the gaze hash and the compute hash beyond being stored side by side; no domain separation; `combined_hash` is a concatenation. | A hash pair from one context can be re-presented in another handshake by the same wallet. Only the `handshake_id` and owner differ. | Medium |
| T3 | `proof_nonce` is stored but never checked for uniqueness. | Nonce gives no replay protection by itself. Replay protection comes only from the PDA seeds (owner + handshake_id). | Low (documentation) |
| T4 | `submit_gaze_attestation` / `submit_compute_proof` can be called again before finalize and overwrite prior values. | Last write wins; no commitment to the first submission. | Low |
| T5 | `revoke_attestation` sets `is_valid = false` but does not claw back allowance already credited to `UserEntropy`. `mint_optx` does not look at any attestation. | Revoking after finalize does not stop minting the allowance it produced. | Medium |
| T6 | `Attestation.optx_minted` is never updated (always 0). | Off-chain readers cannot use it to reconcile mints per attestation. | Low |
| T7 | `close_handshake` frees the Handshake PDA once complete; a new Handshake with the same `handshake_id` can then be initiated. | Re-finalize is still blocked because `Attestation` with the same seeds already exists (Anchor `init` fails). Test coverage for this is in `tests/pq-review-controls.ts`. | Info |
| T8 | jett-vault `set_paused`: `multisig_approvals` is not reset when `pending_action` changes between pause (1) and unpause (2). | One signer's "pause" approval plus another's "unpause" approval reaches the threshold and executes whichever was sent last. `approve_migrate_action` does reset on a change of action; `set_paused` does not. | Medium |
| T9 | jett-vault `mint_optx` records an amount but performs no token CPI ("JOE handles the SPL mint off-chain"). | The on-chain cap is bookkeeping only; real issuance depends on an off-chain actor. | Info / design |
| T10 | jett-vault `aaron_operator` gate is membership in `multisig_signers`, i.e. the same 3 keys that control pause. | Compromise of any one roster key allows writing audits. | Info |

These are review notes against `b78ac5b`, not fixes. Any fix changes program
behaviour and goes through the normal review and Josh's approval.

## 6. Quantum-relevant surface (research view)

- **Ed25519 transaction signatures** (all signers, including the upgrade
  authority and the multisig roster) are the only public-key primitive in
  play. A cryptographically relevant quantum computer would threaten these;
  that risk lives at the Solana/Squads layer.
- **SHA-256** is used for PDAs and the vault hashes. Grover-style speedups
  reduce, but do not remove, the margin of a 256-bit hash; it is not the weak
  point in this design (see T1).
- **No key exchange, encryption, or custom signature scheme exists in this
  repo.** There is no knot-based or other novel cryptography here.

## 7. Crypto-agility direction (draft, not implemented)

- Keep on-chain programs scheme-agnostic. Do not add a custom signature
  verifier to `finalize_attestation`.
- Put agility **off-chain**: a versioned, domain-separated signed claim (see
  `docs/SIGNED-CLAIM-SPEC.md`) carrying an `alg_id`, so jettauth/core can
  dual-sign (classical + lattice) and later drop the classical half without a
  program change.
- If an on-chain anchor is ever wanted, the smallest change is to store a
  32-byte digest of the signed claim in an existing opaque hash field
  (e.g. `compute_proof_hash`), which needs no account-layout or IDL change.
  That is a protocol decision, not part of this draft.
- Rely on Solana/Squads for PQ transaction-signing when and if they ship it.

## 8. Related drafts on this branch

- `docs/SIGNED-CLAIM-SPEC.md`: byte layout for the off-chain claim.
- `formal/`: ProVerif scaffold for replay / double-finalize.
- `tests/pq-review-controls.ts`: bankrun tests for the claimed controls.
- `docs/PQ-SIZE-BENCHMARK.md`: ML-DSA size notes vs Solana limits.
