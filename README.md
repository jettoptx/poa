# poa

Solana programs, SDK, and tooling for Jett Optics **Proof-of-Attention (PoA)**, plus the community vault. This repo is part of the support work for AgenC Market's effort to bring traffic to the **$JTX** token: it holds the on-chain attestation logic, a receipt-verification utility drafted as a future AgenC service, post-quantum (PQ) review research, and the archived JTX flywheel program.

Anchor 0.30.1 · Solana mainnet-beta and devnet · Apache-2.0

| | |
|--|--|
| Site | https://jettoptics.si |
| Docs | https://docs.jettoptics.si/docs |
| Product | https://dojo.jettoptics.si |
| Token notes | [docs/TOKENOMICS.md](docs/TOKENOMICS.md) |

## What's in the repo

| Area | Path | Status |
|--|--|--|
| **PoA Trust** program: handshake, gaze attestation, compute proof, finalize, OPTX mint accounting, revoke, pause | `programs/jtx-optx-devnet-poa-trustjoe` | Deployed on mainnet |
| **Jett Vault** program: contributions, AGT attestations, AARON audit stamp, stake paths, donor NFT | `programs/jett-vault` | Deployed on mainnet |
| **TypeScript SDK**: AGT helpers, PoA Trust client, vault client, tokenomics constants | `sdk/` | Library code |
| **Receipt verification utility**: one receipt in, pass/fail plus a deterministic result hash out | `sdk/verify-receipt.ts`, `scripts/verify-receipt*.ts`, [SERVICE.md](SERVICE.md) | **Draft.** Future AgenC service; not listed, takes no payment |
| **JTX flywheel** program: JTX/JTO pool with a fee indexed to staked weight | `programs/jtx-flywheel`, [docs/jtx-flywheel.md](docs/jtx-flywheel.md) | **Not deployed.** Archive import; run its test suite before any deploy |
| **PQ review research**: threat model, signed-claim spec, ProVerif models, size notes, `pq-claim` stub | `docs/THREAT-MODEL-PQ.md`, `docs/SIGNED-CLAIM-SPEC.md`, `formal/`, `bench/` | **Draft research.** Not a claim that poa is post-quantum secure |
| **Security CI**: gitleaks secret scan, dependency review, CodeQL | `.github/workflows/` | Active on push and PR |

### Program IDs

| Program | Mainnet | Devnet (`--features devnet`) |
|--|--|--|
| PoA Trust | `85sqs4upQiPrvk1NMuyfHVQoW1EGdgk8m2cQb7uMxXTF` | `79nQsecDspUWxvAMyJvK36EUty4yEoP5ssLvHZuNiugF` |
| Jett Vault | `JTX5uXTiZ1M3hJkjv5Cp5F8dr3Jc7nhJbQjCFmgEYA7` | `ExjFkkX3Zogyb5uBeaff8FdKZbjjVHcCHgcaQiP3qQDS` |
| JTX flywheel (not deployed) | localnet id `Ewz1XZQWGJWUXZtBdXz5DR8sYHZkzKD8LGNGNc5uMWyJ` | `7VwcGhwGygXjNyZVPpuL1mXmSTs9jZXnKDCxy2eMhA9C` |

$JTX v2 mint: `JTXGnx83s2QZ2MwYkRD1cBKrqQKSdG5oe8vSYW5Zjoe`. Token-2022, 9 decimals. Upgrade authorities and token facts are recorded in [docs/AUDIT.md](docs/AUDIT.md) and [docs/TOKENOMICS.md](docs/TOKENOMICS.md); re-read the chain before relying on them. Mainnet upgrades go through Squads.

## Quickstart

```bash
# Prerequisites: Rust, Solana CLI, Anchor 0.30.1, Node.js >= 22.20
yarn install        # or: npm install

# Build and test the Rust workspace
cargo build
cargo test

# Receipt verification tests
npm run test:verify-receipt
```

Build for devnet program IDs with `anchor build -p jett-vault -- --features devnet`.

### Verify one PoA receipt

```bash
npx ts-node scripts/verify-receipt.ts receipt.json --delivery delivery.md
```

- Exit code `0` means pass, `1` means fail. The JSON result goes to stdout.
- A receipt passes when the on-chain attestation is valid and not revoked. The utility also checks the PDA derivation and that `combinedHash` matches the stored gaze and compute hashes.
- If the receipt has no `accountData`, the CLI does a read-only RPC lookup using `POA_RPC_URL`.
- Optional local HTTP server: `npx ts-node scripts/verify-receipt-http.ts`, then `POST /verify`.
- The result is unsigned; integrity comes from the SHA-256 hashes.

The AgenC listing draft is in [SERVICE.md](SERVICE.md). The placeholder price is **1.00 USDC**, stored in [`config/receipt-service.json`](config/receipt-service.json) and overridable with `POA_RECEIPT_PRICE_USDC`. It is a placeholder and **not live**; nothing is listed, and this repo takes no payment and holds no keys.

## Post-quantum review (draft research)

These files record what the programs bind today and sketch a possible future off-chain signed claim. None of it is shipped, and none of it changes on-chain layouts.

- [docs/THREAT-MODEL-PQ.md](docs/THREAT-MODEL-PQ.md): what `finalize_attestation` and the stored hashes bind.
- [docs/SIGNED-CLAIM-SPEC.md](docs/SIGNED-CLAIM-SPEC.md): byte layout for a future Ed25519 + ML-DSA-87 dual-signed claim.
- [formal/](formal/README.md): ProVerif models of the handshake, with a negative control.
- [docs/PQ-SIZE-BENCHMARK.md](docs/PQ-SIZE-BENCHMARK.md) and `bench/mldsa-sizes.mjs`: ML-DSA signature sizes.
- [docs/LEGACY-CSTB-SLOT.md](docs/LEGACY-CSTB-SLOT.md): the unused legacy `cstb_mint` field.
- `programs/jtx-optx-devnet-poa-trustjoe/src/pq_claim.rs`: stub behind the default-off `pq-claim` feature; `verify_claim` returns `Unimplemented`.

## CI

| Workflow | What it runs |
|--|--|
| `.github/workflows/security.yml` | gitleaks CLI full-history secret scan (pinned, checksum-verified), dependency review on PRs, CodeQL |
| `.github/workflows/rust.yml` | `cargo build` and `cargo test` |
| `.github/workflows/verify-receipt.yml` | Typecheck and tests for the receipt verifier |
| `.github/workflows/anchor.yml` | Draft SBF build and bankrun review tests from the PQ review branch |

Dependency review fails while GitHub's dependency graph is off for this repo; that is a settings issue, not a code failure.

Before merging changes to on-chain programs, use [docs/MAINNET-PREMERGE-CHECKLIST.md](docs/MAINNET-PREMERGE-CHECKLIST.md).

## Layout

```text
programs/    PoA Trust, Jett Vault, JTX flywheel
crates/      shared-constants
sdk/         TypeScript clients and receipt verifier
scripts/     deploy, init, and verification helpers
tests/       Anchor and bankrun tests
formal/      ProVerif research models (draft)
bench/       ML-DSA size measurement (draft)
config/      placeholder settings for the receipt service draft
docs/        audit, tokenomics, design, and PQ review notes
```

## License

Apache-2.0. See [LICENSE](LICENSE).
