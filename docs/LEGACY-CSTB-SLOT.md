# The legacy `cstb_mint` slot (doc only)

`ProtocolConfig` in `programs/jtx-optx-devnet-poa-trustjoe` has a 32-byte
field named `cstb_mint` (third field, after `authority` and `jtx_mint`).

**What it is.** A leftover from when the crate was called `jtx_cstb_trust`.
`initialize` writes whatever account the authority passes as `cstb_mint`
into this field; it is an `UncheckedAccount` and is not validated.

**What it does.** Nothing. No instruction reads it for gating, minting,
pricing or verification. CompuStable / $CSTB is not a product dependency,
and the compute proof is a caller-supplied opaque hash (see
`docs/THREAT-MODEL-PQ.md`).

**Why it stays.** Removing or renaming it would shift the byte offsets of
every later field in the live `ProtocolConfig` account and change the IDL,
breaking deserialisation for clients and any CPI caller. The field is kept
as an inert layout slot. Clients and the SDK expose it as `cstbMint` with a
"legacy, unused for gating" comment.

**Guidance.** Auditors and integrators can ignore its value. Any future
reuse would be a layout/semantics decision requiring review and Josh's OK;
this document changes nothing on-chain.

Related: the stale `jtx-cstb-trust` package name in `Cargo.lock` is
regenerated on this branch (see the CI-hygiene commit).
