/**
 * $JTX tokenomics constants (v2 mint).
 *
 * POLICY TARGETS, NOT ENFORCED ON-CHAIN. Neither PoA Trust nor Jett Vault caps,
 * mints, or gates $JTX supply. The float target is a treasury policy.
 * Chain facts below were read from mainnet on 2026-12-13; the mint authority is
 * still ACTIVE (held by the treasury Squads vault). Re-read the chain before
 * relying on any of this.
 *
 * Do not confuse with the 22M $OPTX devnet config in scripts/deploy-optx.ts.
 */

export const JTX_MINT = "JTXGnx83s2QZ2MwYkRD1cBKrqQKSdG5oe8vSYW5Zjoe";
export const JTX_DECIMALS = 9;

/** Treasury Squads vault (9Wss...6YD7). Also the mint authority as of 2026-12-13. */
export const TREASURY_VAULT = "9WssADzftzptNnMHLzPZYAFApUfE7qLYChicH1Wh6YD7";

/** Total supply in whole JTX, read on-chain 2026-12-13. */
export const JTX_TOTAL_SUPPLY_UI = 100_000_000n;
/** Public float target in whole JTX (policy). */
export const FLOAT_TARGET_UI = 22_000_000n;
/** Reserve target in whole JTX (policy), held in the treasury vault. */
export const RESERVE_TARGET_UI = 78_000_000n;

/** Owners whose JTX token accounts are excluded from circulating supply. Mirrors docs/Q-JTX/circulating-supply.md. */
export const EXCLUDED_FROM_CIRCULATING: readonly string[] = [
  TREASURY_VAULT,
  "1nc1nerator11111111111111111111111111111111",
  "11111111111111111111111111111111",
];

/** Raw (base-unit) count for 1 JTX. */
export const JTX_RAW_PER_UI = 1_000_000_000n;

/**
 * Circulating supply in raw units: total supply minus excluded balances.
 * All inputs are raw base units (9 decimals).
 */
export function circulating(supplyRaw: bigint, excludedBalancesRaw: readonly bigint[]): bigint {
  let out = supplyRaw;
  for (const b of excludedBalancesRaw) out -= b;
  return out;
}

/** Throws if the policy constants are internally inconsistent. */
export function assertPolicy(): void {
  if (FLOAT_TARGET_UI + RESERVE_TARGET_UI !== JTX_TOTAL_SUPPLY_UI) {
    throw new Error("tokenomics policy: float + reserve must equal total supply");
  }
}
