import { expect } from "chai";
import { createHash } from "crypto";
import * as http from "http";
import { AddressInfo } from "net";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  ATTESTATION_ACCOUNT_LEN,
  PROGRAM_ID_MAINNET,
  RECEIPT_KIND,
  canonicalJson,
  decodeAttestationAccount,
  deriveAttestationPda,
  encodeAttestationAccount,
  renderDeliveryMarkdown,
  sha256Hex,
  verifyReceipt,
} from "../sdk/verify-receipt";
import { createVerifyServer } from "../scripts/verify-receipt-http";

function sampleFields(overrides: Partial<{
  isValid: boolean;
  revokedAt: number | null;
  combinedHash: Buffer;
}> = {}) {
  const owner = Keypair.generate().publicKey;
  const handshakeId = Buffer.alloc(32, 7);
  const gazeTensorHash = Buffer.alloc(32, 0xab);
  const computeProofHash = Buffer.alloc(32, 0xcd);
  const programId = new PublicKey(PROGRAM_ID_MAINNET);
  const [pda, bump] = deriveAttestationPda(owner, handshakeId, programId);
  const data = encodeAttestationAccount({
    owner,
    handshakeId,
    createdAt: 1_700_000_000,
    gazeTensorHash,
    computeProofHash,
    combinedHash: overrides.combinedHash,
    combinedEntropy: 2500n,
    optxMinted: 0n,
    difficultyLevel: 2,
    deviceType: 2,
    isValid: overrides.isValid ?? true,
    revokedAt: overrides.revokedAt ?? null,
    bump,
  });
  return { owner, handshakeId, gazeTensorHash, computeProofHash, pda, bump, data };
}

function receiptFor(sample: ReturnType<typeof sampleFields>) {
  return {
    kind: RECEIPT_KIND,
    cluster: "mainnet-beta",
    attestation: sample.pda.toBase58(),
    owner: sample.owner.toBase58(),
    handshakeId: sample.handshakeId.toString("hex"),
    accountData: sample.data.toString("base64"),
    accountOwner: PROGRAM_ID_MAINNET,
    gazeTensorHash: sample.gazeTensorHash.toString("hex"),
    computeProofHash: sample.computeProofHash.toString("hex"),
  };
}

describe("verify-receipt", () => {
  it("passes a well-formed valid attestation receipt", async () => {
    const sample = sampleFields();
    const result = await verifyReceipt(receiptFor(sample));
    expect(result.pass).to.equal(true);
    expect(result.verdict).to.equal("pass");
    expect(result.details.attestationFields?.owner).to.equal(sample.owner.toBase58());
    expect(result.resultSha256).to.match(/^[0-9a-f]{64}$/);
    const { resultSha256, ...unsigned } = result;
    expect(resultSha256).to.equal(sha256Hex(canonicalJson(unsigned)));
  });

  it("is deterministic for the same receipt bytes", async () => {
    const sample = sampleFields();
    const receipt = receiptFor(sample);
    const a = await verifyReceipt(receipt);
    const b = await verifyReceipt(JSON.stringify(receipt));
    expect(a.resultSha256).to.equal(b.resultSha256);
    expect(a.receiptSha256).to.equal(b.receiptSha256);
  });

  it("fails a revoked attestation the same way verify_attestation does", async () => {
    const sample = sampleFields({ isValid: false, revokedAt: 1_700_000_100 });
    const result = await verifyReceipt(receiptFor(sample));
    expect(result.pass).to.equal(false);
    const validity = result.checks.find((item) => item.name === "attestation_valid");
    expect(validity?.pass).to.equal(false);
  });

  it("fails when combinedHash is not gaze || compute", async () => {
    const sample = sampleFields({ combinedHash: Buffer.alloc(64, 0x11) });
    const result = await verifyReceipt(receiptFor(sample));
    expect(result.pass).to.equal(false);
    const combined = result.checks.find((item) => item.name === "combined_hash");
    expect(combined?.pass).to.equal(false);
  });

  it("fails when the PDA does not match owner and handshakeId", async () => {
    const sample = sampleFields();
    const receipt = receiptFor(sample);
    receipt.attestation = Keypair.generate().publicKey.toBase58();
    const result = await verifyReceipt(receipt);
    expect(result.pass).to.equal(false);
    const seeds = result.checks.find((item) => item.name === "pda_seeds");
    expect(seeds?.pass).to.equal(false);
  });

  it("fails claimed field mismatches", async () => {
    const sample = sampleFields();
    const receipt = receiptFor(sample);
    receipt.owner = Keypair.generate().publicKey.toBase58();
    const result = await verifyReceipt(receipt);
    expect(result.pass).to.equal(false);
    const claimed = result.checks.find((item) => item.name === "claimed_fields");
    expect(claimed?.pass).to.equal(false);
  });

  it("fails a missing account", async () => {
    const sample = sampleFields();
    const result = await verifyReceipt(
      { attestation: sample.pda.toBase58() },
      {
        fetchAccount: async () => null,
      }
    );
    expect(result.pass).to.equal(false);
    const present = result.checks.find((item) => item.name === "account_present");
    expect(present?.pass).to.equal(false);
  });

  it("can verify from an injected read-only account fetch", async () => {
    const sample = sampleFields();
    const result = await verifyReceipt(
      { kind: RECEIPT_KIND, attestation: sample.pda.toBase58() },
      {
        fetchAccount: async () => ({
          owner: PROGRAM_ID_MAINNET,
          data: sample.data,
        }),
      }
    );
    expect(result.pass).to.equal(true);
    expect(result.details.source).to.equal("rpc");
  });

  it("round-trips encode and decode", () => {
    const sample = sampleFields();
    expect(sample.data.length).to.equal(ATTESTATION_ACCOUNT_LEN);
    const decoded = decodeAttestationAccount(sample.data);
    expect(decoded.bump).to.equal(sample.bump);
    expect(decoded.handshakeId).to.equal(sample.handshakeId.toString("hex"));
    expect(decoded.revokedAt).to.equal(null);
  });

  it("renders deterministic delivery markdown whose hash can be published", async () => {
    const sample = sampleFields();
    const result = await verifyReceipt(receiptFor(sample));
    const markdown = renderDeliveryMarkdown(result);
    expect(markdown).to.include("verdict: pass");
    expect(markdown).to.include(result.resultSha256);
    const digest = createHash("sha256").update(markdown).digest("hex");
    expect(digest).to.match(/^[0-9a-f]{64}$/);
  });

  it("serves POST /verify without keys or payment fields", async () => {
    const sample = sampleFields();
    const server = createVerifyServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const health = await fetch(`http://127.0.0.1:${port}/health`);
      expect(health.status).to.equal(200);

      const response = await fetch(`http://127.0.0.1:${port}/verify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(receiptFor(sample)),
      });
      expect(response.status).to.equal(200);
      const body = (await response.json()) as { pass: boolean; resultSha256: string };
      expect(body.pass).to.equal(true);
      expect(body.resultSha256).to.match(/^[0-9a-f]{64}$/);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
  });
});
