/**
 * Single-call PoA attestation receipt verifier.
 *
 * Mirrors on-chain `verify_attestation`: an attestation passes when the
 * account exists, belongs to the PoA Trust program, matches its PDA, has a
 * consistent combined hash, and is still valid (`is_valid && revoked_at`
 * is none). No keys, no payments, no RPC writes.
 */

import { createHash } from "crypto";
import { Connection, PublicKey } from "@solana/web3.js";

export const RECEIPT_KIND = "poa.attestation.v1" as const;
export const RESULT_SCHEMA = "poa.verify-receipt.result.v1" as const;

export const PROGRAM_ID_MAINNET = "85sqs4upQiPrvk1NMuyfHVQoW1EGdgk8m2cQb7uMxXTF";
export const PROGRAM_ID_DEVNET = "79nQsecDspUWxvAMyJvK36EUty4yEoP5ssLvHZuNiugF";

export const DEFAULT_RPC_MAINNET = "https://api.mainnet-beta.solana.com";
export const DEFAULT_RPC_DEVNET = "https://api.devnet.solana.com";

/** Anchor `Attestation` account size, including the 8-byte discriminator. */
export const ATTESTATION_ACCOUNT_LEN = 237;

export type ClusterName = "mainnet-beta" | "devnet";

export type VerifyCheckName =
  | "input"
  | "account_present"
  | "program_owner"
  | "discriminator"
  | "account_length"
  | "pda_seeds"
  | "pda_bump"
  | "combined_hash"
  | "attestation_valid"
  | "claimed_fields";

export interface VerifyCheck {
  name: VerifyCheckName;
  pass: boolean;
  detail: string;
}

export interface AttestationFields {
  owner: string;
  handshakeId: string;
  createdAt: number;
  gazeTensorHash: string;
  computeProofHash: string;
  combinedHash: string;
  combinedEntropy: string;
  optxMinted: string;
  difficultyLevel: number;
  deviceType: number;
  isValid: boolean;
  revokedAt: number | null;
  bump: number;
}

export interface PoaReceiptInput {
  kind?: string;
  cluster?: ClusterName | string;
  programId?: string;
  attestation: string;
  owner?: string;
  handshakeId?: string;
  accountData?: string;
  accountOwner?: string;
  gazeTensorHash?: string;
  computeProofHash?: string;
  combinedHash?: string;
  isValid?: boolean;
  revokedAt?: number | null;
}

export interface VerifyReceiptOptions {
  /** Read-only RPC used when the receipt omits `accountData`. */
  rpcUrl?: string;
  cluster?: ClusterName;
  /** Injected fetch for tests. */
  fetchAccount?: (
    attestation: string,
    rpcUrl: string
  ) => Promise<{ owner: string; data: Buffer } | null>;
}

export interface VerifyReceiptResult {
  schema: typeof RESULT_SCHEMA;
  pass: boolean;
  verdict: "pass" | "fail";
  receiptSha256: string;
  checks: VerifyCheck[];
  details: {
    cluster: ClusterName;
    programId: string;
    attestation: string | null;
    source: "accountData" | "rpc" | "none";
    attestationFields: AttestationFields | null;
  };
  resultSha256: string;
}

const CHECK_ORDER: VerifyCheckName[] = [
  "input",
  "account_present",
  "program_owner",
  "discriminator",
  "account_length",
  "pda_seeds",
  "pda_bump",
  "combined_hash",
  "attestation_valid",
  "claimed_fields",
];

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function attestationDiscriminator(): Buffer {
  return createHash("sha256").update("account:Attestation").digest().subarray(0, 8);
}

export function programIdForCluster(cluster: ClusterName): string {
  switch (cluster) {
    case "mainnet-beta":
      return PROGRAM_ID_MAINNET;
    case "devnet":
      return PROGRAM_ID_DEVNET;
    default: {
      const exhaustive: never = cluster;
      throw new Error(`unsupported cluster: ${exhaustive}`);
    }
  }
}

export function defaultRpcForCluster(cluster: ClusterName): string {
  switch (cluster) {
    case "mainnet-beta":
      return DEFAULT_RPC_MAINNET;
    case "devnet":
      return DEFAULT_RPC_DEVNET;
    default: {
      const exhaustive: never = cluster;
      throw new Error(`unsupported cluster: ${exhaustive}`);
    }
  }
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)
    );
    const out: Record<string, unknown> = {};
    for (const [key, nested] of entries) {
      out[key] = sortValue(nested);
    }
    return out;
  }
  return value;
}

function receiptDigestInput(raw: unknown): string {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      try {
        return canonicalJson(JSON.parse(trimmed));
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }
  return canonicalJson(raw ?? null);
}

export function parseReceiptInput(raw: unknown): PoaReceiptInput {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      return parseReceiptInput(JSON.parse(trimmed));
    }
    return { attestation: trimmed, kind: RECEIPT_KIND };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("receipt must be a JSON object or an attestation PDA string");
  }
  const obj = raw as Record<string, unknown>;
  const attestation = obj.attestation;
  if (typeof attestation !== "string" || attestation.trim() === "") {
    throw new Error("receipt.attestation is required");
  }
  return {
    kind: optionalString(obj.kind),
    cluster: optionalString(obj.cluster),
    programId: optionalString(obj.programId),
    attestation: attestation.trim(),
    owner: optionalString(obj.owner),
    handshakeId: optionalString(obj.handshakeId),
    accountData: optionalString(obj.accountData),
    accountOwner: optionalString(obj.accountOwner),
    gazeTensorHash: optionalString(obj.gazeTensorHash),
    computeProofHash: optionalString(obj.computeProofHash),
    combinedHash: optionalString(obj.combinedHash),
    isValid: optionalBoolean(obj.isValid),
    revokedAt: optionalRevokedAt(obj.revokedAt),
  };
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new Error("expected string field");
  }
  return value;
}

function optionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") {
    throw new Error("expected boolean field");
  }
  return value;
}

function optionalRevokedAt(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("revokedAt must be a unix timestamp or null");
  }
  return value;
}

function resolveCluster(
  receipt: PoaReceiptInput,
  override?: ClusterName
): ClusterName {
  const raw = override ?? receipt.cluster ?? "mainnet-beta";
  if (raw === "mainnet-beta" || raw === "mainnet") return "mainnet-beta";
  if (raw === "devnet") return "devnet";
  throw new Error(`unsupported cluster: ${raw}`);
}

function hexOf(bytes: Buffer | Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function parseHex(value: string, expectedBytes: number, label: string): Buffer {
  const hex = value.startsWith("0x") ? value.slice(2) : value;
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== expectedBytes * 2) {
    throw new Error(`${label} must be ${expectedBytes} bytes of hex`);
  }
  return Buffer.from(hex, "hex");
}

function readPubkey(data: Buffer, offset: number): PublicKey {
  return new PublicKey(data.subarray(offset, offset + 32));
}

function readI64(data: Buffer, offset: number): bigint {
  return data.readBigInt64LE(offset);
}

function readU64(data: Buffer, offset: number): bigint {
  return data.readBigUInt64LE(offset);
}

export function decodeAttestationAccount(data: Buffer): AttestationFields {
  if (data.length < ATTESTATION_ACCOUNT_LEN) {
    throw new Error(
      `attestation account is ${data.length} bytes; expected ${ATTESTATION_ACCOUNT_LEN}`
    );
  }
  const disc = data.subarray(0, 8);
  if (!disc.equals(attestationDiscriminator())) {
    throw new Error("account discriminator is not Attestation");
  }

  let offset = 8;
  const owner = readPubkey(data, offset);
  offset += 32;
  const handshakeId = data.subarray(offset, offset + 32);
  offset += 32;
  const createdAt = Number(readI64(data, offset));
  offset += 8;
  const gazeTensorHash = data.subarray(offset, offset + 32);
  offset += 32;
  const computeProofHash = data.subarray(offset, offset + 32);
  offset += 32;
  const combinedHash = data.subarray(offset, offset + 64);
  offset += 64;
  const combinedEntropy = readU64(data, offset);
  offset += 8;
  const optxMinted = readU64(data, offset);
  offset += 8;
  const difficultyLevel = data.readUInt8(offset);
  offset += 1;
  const deviceType = data.readUInt8(offset);
  offset += 1;
  const isValid = data.readUInt8(offset) !== 0;
  offset += 1;
  const revokedTag = data.readUInt8(offset);
  offset += 1;
  const revokedValue = Number(readI64(data, offset));
  offset += 8;
  const bump = data.readUInt8(offset);

  return {
    owner: owner.toBase58(),
    handshakeId: hexOf(handshakeId),
    createdAt,
    gazeTensorHash: hexOf(gazeTensorHash),
    computeProofHash: hexOf(computeProofHash),
    combinedHash: hexOf(combinedHash),
    combinedEntropy: combinedEntropy.toString(),
    optxMinted: optxMinted.toString(),
    difficultyLevel,
    deviceType,
    isValid,
    revokedAt: revokedTag === 0 ? null : revokedValue,
    bump,
  };
}

export function encodeAttestationAccount(fields: {
  owner: PublicKey;
  handshakeId: Buffer;
  createdAt: number;
  gazeTensorHash: Buffer;
  computeProofHash: Buffer;
  combinedHash?: Buffer;
  combinedEntropy: bigint;
  optxMinted: bigint;
  difficultyLevel: number;
  deviceType: number;
  isValid: boolean;
  revokedAt: number | null;
  bump: number;
}): Buffer {
  const data = Buffer.alloc(ATTESTATION_ACCOUNT_LEN);
  attestationDiscriminator().copy(data, 0);
  let offset = 8;
  fields.owner.toBuffer().copy(data, offset);
  offset += 32;
  fields.handshakeId.copy(data, offset);
  offset += 32;
  data.writeBigInt64LE(BigInt(fields.createdAt), offset);
  offset += 8;
  fields.gazeTensorHash.copy(data, offset);
  offset += 32;
  fields.computeProofHash.copy(data, offset);
  offset += 32;
  const combined =
    fields.combinedHash ??
    Buffer.concat([fields.gazeTensorHash, fields.computeProofHash]);
  combined.copy(data, offset);
  offset += 64;
  data.writeBigUInt64LE(fields.combinedEntropy, offset);
  offset += 8;
  data.writeBigUInt64LE(fields.optxMinted, offset);
  offset += 8;
  data.writeUInt8(fields.difficultyLevel, offset);
  offset += 1;
  data.writeUInt8(fields.deviceType, offset);
  offset += 1;
  data.writeUInt8(fields.isValid ? 1 : 0, offset);
  offset += 1;
  if (fields.revokedAt === null) {
    data.writeUInt8(0, offset);
    offset += 1;
    data.writeBigInt64LE(0n, offset);
    offset += 8;
  } else {
    data.writeUInt8(1, offset);
    offset += 1;
    data.writeBigInt64LE(BigInt(fields.revokedAt), offset);
    offset += 8;
  }
  data.writeUInt8(fields.bump, offset);
  return data;
}

export function deriveAttestationPda(
  owner: PublicKey,
  handshakeId: Buffer,
  programId: PublicKey
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("attestation"), owner.toBuffer(), handshakeId],
    programId
  );
}

async function defaultFetchAccount(
  attestation: string,
  rpcUrl: string
): Promise<{ owner: string; data: Buffer } | null> {
  const connection = new Connection(rpcUrl, "confirmed");
  const info = await connection.getAccountInfo(new PublicKey(attestation), "confirmed");
  if (!info) return null;
  return { owner: info.owner.toBase58(), data: Buffer.from(info.data) };
}

function check(
  name: VerifyCheckName,
  pass: boolean,
  detail: string
): VerifyCheck {
  return { name, pass, detail };
}

function finalizeResult(
  partial: Omit<VerifyReceiptResult, "resultSha256" | "pass" | "verdict">
): VerifyReceiptResult {
  const checks = CHECK_ORDER.map((name) => {
    const found = partial.checks.find((item) => item.name === name);
    return found ?? check(name, false, "check did not run");
  });
  const pass = checks.every((item) => item.pass);
  const unsigned = {
    schema: partial.schema,
    pass,
    verdict: pass ? ("pass" as const) : ("fail" as const),
    receiptSha256: partial.receiptSha256,
    checks,
    details: partial.details,
  };
  return {
    ...unsigned,
    resultSha256: sha256Hex(canonicalJson(unsigned)),
  };
}

/**
 * Verify one PoA attestation receipt.
 *
 * Accepts a receipt object, a JSON string, or a bare attestation PDA.
 * Returns pass/fail, per-check details, and a deterministic result hash.
 */
export async function verifyReceipt(
  raw: unknown,
  options: VerifyReceiptOptions = {}
): Promise<VerifyReceiptResult> {
  const receiptSha256 = sha256Hex(receiptDigestInput(raw));

  let receipt: PoaReceiptInput;
  try {
    receipt = parseReceiptInput(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return finalizeResult({
      schema: RESULT_SCHEMA,
      receiptSha256,
      checks: [check("input", false, message)],
      details: {
        cluster: options.cluster ?? "mainnet-beta",
        programId: programIdForCluster(options.cluster ?? "mainnet-beta"),
        attestation: null,
        source: "none",
        attestationFields: null,
      },
    });
  }

  let cluster: ClusterName;
  try {
    cluster = resolveCluster(receipt, options.cluster);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return finalizeResult({
      schema: RESULT_SCHEMA,
      receiptSha256,
      checks: [check("input", false, message)],
      details: {
        cluster: "mainnet-beta",
        programId: PROGRAM_ID_MAINNET,
        attestation: receipt.attestation,
        source: "none",
        attestationFields: null,
      },
    });
  }

  const expectedProgramId = receipt.programId ?? programIdForCluster(cluster);
  const checks: VerifyCheck[] = [];
  checks.push(check("input", true, "receipt parsed"));

  if (receipt.kind && receipt.kind !== RECEIPT_KIND) {
    checks[0] = check(
      "input",
      false,
      `unsupported receipt kind: ${receipt.kind}`
    );
  }

  let attestationKey: PublicKey;
  try {
    attestationKey = new PublicKey(receipt.attestation);
  } catch {
    return finalizeResult({
      schema: RESULT_SCHEMA,
      receiptSha256,
      checks: [
        check("input", false, "attestation is not a valid Solana public key"),
      ],
      details: {
        cluster,
        programId: expectedProgramId,
        attestation: receipt.attestation,
        source: "none",
        attestationFields: null,
      },
    });
  }

  let accountOwner: string | undefined = receipt.accountOwner;
  let accountData: Buffer | undefined;
  let source: "accountData" | "rpc" | "none" = "none";

  if (receipt.accountData) {
    const compact = receipt.accountData.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 !== 0) {
      checks.push(check("account_present", false, "accountData is not valid base64"));
    } else {
      accountData = Buffer.from(compact, "base64");
      source = "accountData";
    }
  }

  if (!accountData) {
    const rpcUrl = options.rpcUrl ?? defaultRpcForCluster(cluster);
    const fetcher = options.fetchAccount ?? defaultFetchAccount;
    try {
      const fetched = await fetcher(attestationKey.toBase58(), rpcUrl);
      if (!fetched) {
        checks.push(
          check("account_present", false, "attestation account not found")
        );
      } else {
        accountOwner = fetched.owner;
        accountData = fetched.data;
        source = "rpc";
        checks.push(check("account_present", true, `fetched from ${source}`));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      checks.push(check("account_present", false, `rpc read failed: ${message}`));
    }
  } else if (!checks.some((item) => item.name === "account_present")) {
    checks.push(check("account_present", true, "accountData supplied on receipt"));
  }

  if (!accountData) {
    return finalizeResult({
      schema: RESULT_SCHEMA,
      receiptSha256,
      checks,
      details: {
        cluster,
        programId: expectedProgramId,
        attestation: attestationKey.toBase58(),
        source,
        attestationFields: null,
      },
    });
  }

  const ownerOk = accountOwner === undefined || accountOwner === expectedProgramId;
  checks.push(
    check(
      "program_owner",
      ownerOk,
      accountOwner
        ? ownerOk
          ? `account owner ${accountOwner}`
          : `account owner ${accountOwner} does not match program ${expectedProgramId}`
        : "account owner omitted; skipped live owner check"
    )
  );

  const lengthOk = accountData.length >= ATTESTATION_ACCOUNT_LEN;
  checks.push(
    check(
      "account_length",
      lengthOk,
      lengthOk
        ? `account length ${accountData.length}`
        : `account length ${accountData.length} is shorter than ${ATTESTATION_ACCOUNT_LEN}`
    )
  );

  const discOk =
    lengthOk && accountData.subarray(0, 8).equals(attestationDiscriminator());
  checks.push(
    check(
      "discriminator",
      discOk,
      discOk ? "Attestation discriminator matched" : "Attestation discriminator mismatch"
    )
  );

  let fields: AttestationFields | null = null;
  if (lengthOk && discOk) {
    try {
      fields = decodeAttestationAccount(accountData);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      checks.push(check("discriminator", false, message));
    }
  }

  if (!fields) {
    return finalizeResult({
      schema: RESULT_SCHEMA,
      receiptSha256,
      checks,
      details: {
        cluster,
        programId: expectedProgramId,
        attestation: attestationKey.toBase58(),
        source,
        attestationFields: null,
      },
    });
  }

  const owner = new PublicKey(fields.owner);
  const handshakeId = Buffer.from(fields.handshakeId, "hex");
  const programKey = new PublicKey(expectedProgramId);
  const [derived, derivedBump] = deriveAttestationPda(owner, handshakeId, programKey);
  const seedsOk = derived.equals(attestationKey);
  checks.push(
    check(
      "pda_seeds",
      seedsOk,
      seedsOk
        ? `PDA matches owner + handshakeId`
        : `derived PDA ${derived.toBase58()} does not match ${attestationKey.toBase58()}`
    )
  );
  const bumpOk = fields.bump === derivedBump;
  checks.push(
    check(
      "pda_bump",
      bumpOk,
      bumpOk
        ? `bump ${fields.bump}`
        : `stored bump ${fields.bump} does not match derived bump ${derivedBump}`
    )
  );

  const expectedCombined = fields.gazeTensorHash + fields.computeProofHash;
  const combinedOk = fields.combinedHash === expectedCombined;
  checks.push(
    check(
      "combined_hash",
      combinedOk,
      combinedOk
        ? "combinedHash equals gazeTensorHash || computeProofHash"
        : "combinedHash does not equal gazeTensorHash || computeProofHash"
    )
  );

  const validOk = fields.isValid && fields.revokedAt === null;
  checks.push(
    check(
      "attestation_valid",
      validOk,
      validOk
        ? "is_valid is true and revoked_at is none"
        : `is_valid=${fields.isValid} revoked_at=${fields.revokedAt}`
    )
  );

  const claimedMismatches: string[] = [];
  if (receipt.owner && receipt.owner !== fields.owner) {
    claimedMismatches.push("owner");
  }
  if (receipt.handshakeId) {
    try {
      const claimed = hexOf(parseHex(receipt.handshakeId, 32, "handshakeId"));
      if (claimed !== fields.handshakeId) claimedMismatches.push("handshakeId");
    } catch {
      claimedMismatches.push("handshakeId");
    }
  }
  if (receipt.gazeTensorHash) {
    try {
      const claimed = hexOf(parseHex(receipt.gazeTensorHash, 32, "gazeTensorHash"));
      if (claimed !== fields.gazeTensorHash) claimedMismatches.push("gazeTensorHash");
    } catch {
      claimedMismatches.push("gazeTensorHash");
    }
  }
  if (receipt.computeProofHash) {
    try {
      const claimed = hexOf(
        parseHex(receipt.computeProofHash, 32, "computeProofHash")
      );
      if (claimed !== fields.computeProofHash) {
        claimedMismatches.push("computeProofHash");
      }
    } catch {
      claimedMismatches.push("computeProofHash");
    }
  }
  if (receipt.combinedHash) {
    try {
      const claimed = hexOf(parseHex(receipt.combinedHash, 64, "combinedHash"));
      if (claimed !== fields.combinedHash) claimedMismatches.push("combinedHash");
    } catch {
      claimedMismatches.push("combinedHash");
    }
  }
  if (receipt.isValid !== undefined && receipt.isValid !== fields.isValid) {
    claimedMismatches.push("isValid");
  }
  if (receipt.revokedAt !== undefined && receipt.revokedAt !== fields.revokedAt) {
    claimedMismatches.push("revokedAt");
  }
  checks.push(
    check(
      "claimed_fields",
      claimedMismatches.length === 0,
      claimedMismatches.length === 0
        ? "claimed receipt fields match account data"
        : `claimed fields mismatch: ${claimedMismatches.join(", ")}`
    )
  );

  return finalizeResult({
    schema: RESULT_SCHEMA,
    receiptSha256,
    checks,
    details: {
      cluster,
      programId: expectedProgramId,
      attestation: attestationKey.toBase58(),
      source,
      attestationFields: fields,
    },
  });
}

export function renderDeliveryMarkdown(result: VerifyReceiptResult): string {
  const lines = [
    "# PoA receipt verification",
    "",
    `- schema: ${result.schema}`,
    `- verdict: ${result.verdict}`,
    `- pass: ${result.pass}`,
    `- resultSha256: ${result.resultSha256}`,
    `- receiptSha256: ${result.receiptSha256}`,
    `- cluster: ${result.details.cluster}`,
    `- programId: ${result.details.programId}`,
    `- attestation: ${result.details.attestation ?? "none"}`,
    `- source: ${result.details.source}`,
    "",
    "## Checks",
    "",
  ];
  for (const item of result.checks) {
    lines.push(`- ${item.pass ? "pass" : "fail"} ${item.name}: ${item.detail}`);
  }
  lines.push("", "## Details", "");
  lines.push("```json");
  lines.push(canonicalJson(result.details));
  lines.push("```");
  lines.push("");
  return lines.join("\n");
}
