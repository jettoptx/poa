# JTX circulating supply

Public circulating-supply URL for the Jupiter token verification (VRFD) form.

## Endpoint

`GET https://api.jettoptics.si/v1/jtx/circulating-supply`

- **200** `application/json`: `{"circulatingSupply": <number>}`
- Example, observed 2026-12-13 9:58 PM MT (2026-12-14 04:58 UTC): `{"circulatingSupply":1816.438333978}`
- CORS: `Access-Control-Allow-Origin: *`
- Edge cache: `Cache-Control: public, max-age=14400`
- Upstream RPC failure: **502** `{"error":"upstream_rpc_failed"}` (not cached)
- Any other path on `api.jettoptics.si`: **404**

## Mint

`JTXGnx83s2QZ2MwYkRD1cBKrqQKSdG5oe8vSYW5Zjoe` — decimals 9, total supply 100,000,000.

## Definition

`circulatingSupply` = `getTokenSupply(mint)` minus the JTX held in every token account owned by these excluded wallets:

| Address | Wallet |
|---------|--------|
| `9WssADzftzptNnMHLzPZYAFApUfE7qLYChicH1Wh6YD7` | Space Cowboys treasury, Squads vault |
| `1nc1nerator11111111111111111111111111111111` | Solana incinerator |
| `11111111111111111111111111111111` | System Program |

The retired faucet is counted as circulating (decision 2026-12-13).

## Source

Served by a Cloudflare Worker on the `jettoptics.si` zone. The source is the aaron Worker in the `jett-optx/core` repo: `workers/aaron/src/jtx-circulating.ts` and `workers/aaron/src/jtx-circulating-config.ts`.
