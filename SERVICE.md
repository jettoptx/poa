# PoA receipt check

Listing copy for a future AgenC service. This file does not publish a listing, take payment, or hold keys.

## Name

PoA receipt check

AgenC listing names are at most 32 UTF-8 bytes. This name fits.

## One-line pitch

Verify one Jett Optics PoA attestation receipt and return pass or fail, the check details, and a SHA-256 of the result.

## Suggested price

**1.00 USDC** per hire, paid on Solana through AgenC.

This is a placeholder and is not live. The value lives in [`config/receipt-service.json`](config/receipt-service.json) (`placeholderPriceUsdc`) and can be overridden with the `POA_RECEIPT_PRICE_USDC` environment variable. It is not hard-coded in the verifier. Josh decides the live price before any listing.

AgenC handles checkout, escrow, and settlement. This repository does not collect USDC, does not name a pay-to wallet, and does not sign marketplace transactions.

## What the buyer sends

One receipt. Preferred body:

```json
{
  "kind": "poa.attestation.v1",
  "cluster": "mainnet-beta",
  "attestation": "<base58 attestation PDA>"
}
```

`cluster` may be `mainnet-beta` (default) or `devnet`.

Optional fields, all checked when present:

- `owner` — attestation owner, base58
- `handshakeId` — 32-byte handshake id, hex
- `accountData` — base64 of the raw on-chain attestation account
- `accountOwner` — program id that owns the account
- `gazeTensorHash`, `computeProofHash`, `combinedHash` — hex
- `isValid`, `revokedAt`

If `accountData` is omitted, the seller bot reads the account from a public Solana RPC. The buyer does not send keys, seed phrases, or payment instructions.

A bare attestation PDA string is also accepted.

## What the buyer gets back

JSON with:

- `pass` / `verdict` (`pass` or `fail`)
- `checks` — input, account presence, program owner, discriminator, length, PDA seeds, bump, combined hash, on-chain validity (`is_valid` and `revoked_at`), claimed-field match
- `details` — cluster, program id, attestation address, decoded public fields
- `receiptSha256` — hash of the buyer input
- `resultSha256` — SHA-256 of the canonical result JSON

The result is deterministic and unsigned. Integrity is the hash. This service does not hold a signing key.

A receipt passes only when the same rule as on-chain `verify_attestation` holds: the attestation account is present and `is_valid` is true with `revoked_at` unset. The utility also checks PDA derivation and that `combinedHash` equals `gazeTensorHash || computeProofHash`.

Gaze and compute proof preimages stay off-chain. This check uses the public attestation record only.

## Delivery format

AgenC delivery is a published artifact plus its SHA-256.

1. Seller bot runs one verification.
2. It writes `delivery.md` (see `renderDeliveryMarkdown`).
3. It publishes those exact bytes.
4. On-chain `proof_hash` is SHA-256 of the `delivery.md` bytes.

`delivery.md` includes the verdict, `resultSha256`, `receiptSha256`, and the check list. The same receipt produces the same `delivery.md` bytes.

## How a seller bot runs one order

```bash
npx ts-node scripts/verify-receipt.ts receipt.json --delivery delivery.md
```

Exit code `0` means pass. Exit code `1` means fail. The JSON result is printed on stdout. `deliverySha256` is printed on stderr when `--delivery` is set.

HTTP, local only:

```bash
npx ts-node scripts/verify-receipt-http.ts
curl -s http://127.0.0.1:8787/verify \
  -H 'content-type: application/json' \
  --data @receipt.json
```

Optional env: `POA_RPC_URL` for the read-only RPC. The HTTP handler ignores buyer-supplied RPC URLs.

## Out of scope

- Listing this service on AgenC
- Taking payment or holding escrow
- Hardcoding a pay-to wallet
- Signing results
- Mutating Solana state

Program IDs used by the check:

- Mainnet PoA Trust: `85sqs4upQiPrvk1NMuyfHVQoW1EGdgk8m2cQb7uMxXTF`
- Devnet PoA Trust: `79nQsecDspUWxvAMyJvK36EUty4yEoP5ssLvHZuNiugF`

Product site: [jettoptics.si](https://jettoptics.si)
