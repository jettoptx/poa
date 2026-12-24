# $JTX and $OPTX

**Status:** DRAFT for owner review (drafted 2026-12-13; supersedes the 2026-11-23 public note). Not published.
**Programs:** PoA Trust + Jett Vault in this repository

---

## Tokens

**$JTX v2** is the utility token. Mint `JTXGnx83s2QZ2MwYkRD1cBKrqQKSdG5oe8vSYW5Zjoe` on mainnet.

On-chain facts, read from mainnet on 2026-12-13:

| Field | Value |
|-------|-------|
| Token program | Token-2022 |
| Decimals | 9 |
| Total supply | 100,000,000 JTX |
| Mint authority | `9WssADzftzptNnMHLzPZYAFApUfE7qLYChicH1Wh6YD7` (Squads vault, **active**) |
| Freeze authority | none |
| Metadata update authority | `9WssADzftzptNnMHLzPZYAFApUfE7qLYChicH1Wh6YD7` |
| Extensions | metadata pointer, token metadata (no transfer fee, no transfer hook) |

**The mint authority is not revoked.** It is held by the Space Cowboys treasury Squads vault, so total supply is not provably fixed. Any change (revoke or keep) is a decision for the owner and is executed through a Squads proposal. This file will be updated only after that happens.

The legacy $JTX v1 mint (`9XpJiKEYzq5yDo5pJzRfjSRMPL2yPfDQXgiN7uYtBhUj`) is a different token; its mint authority is revoked.

**$OPTX** is the public attention token. It is separate from $JTX.

Buy $JTX at [space.jettoptics.si/buy](https://space.jettoptics.si/buy).

---

## Supply policy (target, not enforced on-chain)

- **Total supply:** 100,000,000 JTX.
- **Public float target:** 22,000,000 JTX.
- **Reserve:** about 78,000,000 JTX, held in the Space Cowboys treasury Squads vault `9WssADzftzptNnMHLzPZYAFApUfE7qLYChicH1Wh6YD7` (`9Wss…6YD7`).

This is a treasury policy. It is **not** enforced by program code: neither PoA Trust nor Jett Vault is in the path of treasury transfers, and neither mints or caps $JTX. Do not describe $JTX as "hard-capped at 22M". The float number only becomes true as the treasury releases tokens, and the mint authority above is still active.

**Current state (2026-12-13):** the treasury token account holds 99,998,182.561666022 JTX, so about 1,816 JTX are circulating. The 22M target has not been reached.

### Circulating supply definition

Circulating supply = mint supply minus the JTX held in token accounts owned by the excluded wallets (treasury vault, incinerator, System Program). Full definition, endpoint and example response: [docs/Q-JTX/circulating-supply.md](Q-JTX/circulating-supply.md). Constants for these targets live in `sdk/tokenomics.ts`.

Allocation buckets inside the 22M float and the 78M reserve are not published here.

---

## Hold tiers (status pending owner decision)

Product copy treats Mojo, DOJO, and Space Cowboy as retired, not as an $OPTX emission ladder. Do not publish per-tier $OPTX rates as the current model.

The code still contains the 12 / 444 / 1,111 $JTX thresholds (`crates/shared-constants`), and `stake_for_tier` in Jett Vault enforces them as stake-position accounting. Until the owner decides whether those stake tiers stay, this note does not call them retired or live. Retired claims:

- Basic / Mojo / DOJO / Space Cowboy as an $OPTX emission ladder
- Hold thresholds of 12, 444, and 1,111 $JTX minting different $OPTX base rates
- A "Potential only" basic tier versus a paid real-mint tier

---

## What the programs do

PoA Trust can record a successful attestation and add to an on-chain mint allowance. `mint_optx` can deduct that allowance. That is program accounting. It is not a product tier table, and it does not by itself define who receives $OPTX.

Jett Vault keeps community-vault, attestation, and stake-position instructions. Jett Vault moves $JTX only with `transfer_checked`; it does not mint $JTX.

The $22M figure in `scripts/deploy-optx.ts` is the $OPTX devnet config (6 decimals). It is unrelated to the $JTX float.

---

*Last updated: 2026-12-13 (draft)*
