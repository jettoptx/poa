# formal/ (DRAFT research scaffold)

ProVerif 2.x models of the PoA Trust handshake
(`initiate → gaze attest → compute proof → finalize → mint`). Off-chain
files only; nothing here is built into the programs.

| File | Purpose |
|---|---|
| `poa_handshake.pv` | Model of the guarded state machine on `main` (b78ac5b) |
| `poa_handshake_noguard.pv` | Negative control: finalize/mint replicated, as if `finalized`/`claimed` and the Attestation PDA `init` were missing |
| `run.sh` | Runs both; set `PROVERIF=/path/to/proverif` if needed |

## Queries

| Id | Property | `poa_handshake.pv` | `..._noguard.pv` |
|---|---|---|---|
| Q0 | Finalize is reachable (sanity, expect "is false") | false (reachable) ✔ | false (reachable) ✔ |
| Q1 | Double-finalize: `inj Finalized ⇒ inj Initiated` | **true** | **false** (attack found) |
| Q2 | Finalize only after both gaze and compute for the same signer + handshake | true | true |
| Q3 | Replay / mint: `inj Minted ⇒ inj Finalized` | **true** | **false** (attack found) |
| Q4 | Finalize for the honest key only if that wallet signed it | true | true |

Run locally on 2026-12-08 with ProVerif 2.05 built from the INRIA source
tarball; each file finishes in well under a second.

## Abstractions and limits (read before citing)

- Ed25519 is an ideal signature; the Solana runtime is "accept a tx only if
  signed by the named account". Blockhash/tx-dedup is not modelled.
- PDA `init`-once is abstracted as a **fresh** handshake name per initiate,
  and the per-handshake flow is sequential. ProVerif's Horn-clause
  abstraction does not model mutable account state, so Q1/Q3 hold *for this
  abstraction*; they are evidence the guards are the right shape, not a proof
  about the deployed bytecode. A Tamarin model with explicit state would be
  the next step if stronger assurance is wanted.
- `close_handshake` followed by re-initiating the same `handshake_id`
  (gap T7) is not representable with fresh names; it is covered by the
  bankrun test in `tests/pq-review-controls.ts` instead.
- Gaze/compute hashes are attacker-chosen bitstrings. The model makes **no**
  claim that they prove human attention or compute (gap T1).
- Mint is "one unit per finalize"; the real allowance pooling, revoke
  (T5) and pause are not modelled.
- No post-quantum property is modelled or claimed.
