// ============================================================================
// pq-review-controls.ts  (DRAFT review tests, bankrun only, no network)
// ============================================================================
// Exercises the controls docs/THREAT-MODEL-PQ.md relies on, against the
// compiled programs in an in-memory bank:
//   PoA Trust : double-finalize, replay after close_handshake, revoke,
//               paused mint, paused initiate
//   jett-vault: set_subscription -> Deprecated, aaron_operator must be in
//               multisig_signers, paused mint, revoke, set_paused
//               cross-action approval mixing (documents current behaviour, T8)
//
// No IDL needed: instructions are encoded by hand (Anchor discriminator =
// sha256("global:<ix>")[..8] + borsh args). Program IDs come from Anchor.toml
// [programs.localnet] unless POA_TRUST_PROGRAM_ID / POA_VAULT_PROGRAM_ID are
// set. The .so files are read from $SBF_OUT_DIR (default target/deploy):
//   cargo-build-sbf --manifest-path programs/<prog>/Cargo.toml --sbf-out-dir target/deploy
// Run:
//   npx ts-mocha -p ./tsconfig.json -t 1000000 tests/pq-review-controls.ts
// ============================================================================

import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js"
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token"
import { start, type ProgramTestContext } from "solana-bankrun"
import { expect } from "chai"
import { createHash, randomBytes } from "crypto"
import * as fs from "fs"
import * as path from "path"

// Run from the repo root (as the npm scripts do); override with POA_ROOT.
const ROOT = path.resolve(process.env.POA_ROOT || process.cwd())
process.env.RUST_LOG = process.env.RUST_LOG || "error" // quiet bank logs; set RUST_LOG=debug to see them
process.env.SBF_OUT_DIR = process.env.SBF_OUT_DIR || path.join(ROOT, "target", "deploy")

function localnetId(name: string): string {
  const toml = fs.readFileSync(path.join(ROOT, "Anchor.toml"), "utf8")
  const section = toml.split("[programs.localnet]")[1]?.split("\n[")[0] ?? ""
  const m = section.match(new RegExp(`^${name}\\s*=\\s*"([^"]+)"`, "m"))
  if (!m) throw new Error(`program ${name} not found in Anchor.toml [programs.localnet]`)
  return m[1]
}

const TRUST_ID = new PublicKey(process.env.POA_TRUST_PROGRAM_ID || localnetId("jtx_optx_devnet_poa_trustjoe"))
const VAULT_ID = new PublicKey(process.env.POA_VAULT_PROGRAM_ID || localnetId("jett_vault"))
const TOKEN_2022_ID = TOKEN_2022_PROGRAM_ID

// ── encoding helpers ────────────────────────────────────────────────────────
const disc = (ix: string) => createHash("sha256").update(`global:${ix}`).digest().subarray(0, 8)
const u8 = (n: number) => Buffer.from([n])
const bool = (b: boolean) => Buffer.from([b ? 1 : 0])
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
const i16x3 = (a: number[]) => Buffer.concat(a.map((n) => { const b = Buffer.alloc(2); b.writeInt16LE(n); return b }))
const u64 = (n: bigint | number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b }
const i64 = (n: bigint | number) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b }
const u64x3 = (a: number[]) => Buffer.concat(a.map(u64))
const h32 = (s: string) => createHash("sha256").update(s).digest()
const pda = (seeds: Buffer[], pid: PublicKey) => PublicKey.findProgramAddressSync(seeds, pid)[0]
const meta = (pubkey: PublicKey, isSigner = false, isWritable = false) => ({ pubkey, isSigner, isWritable })

let nonceCounter = 0
async function send(ctx: ProgramTestContext, ixs: TransactionInstruction[], signers: Keypair[]) {
  const tx = new Transaction()
  // Unique compute-limit per tx so identical retries are not deduplicated.
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 + (++nonceCounter) }))
  ixs.forEach((ix) => tx.add(ix))
  tx.recentBlockhash = ctx.lastBlockhash
  tx.feePayer = signers[0].publicKey
  tx.sign(...signers)
  return ctx.banksClient.tryProcessTransaction(tx)
}

function customErr(res: any): number | null {
  const r = res.result
  if (!r) return null
  const s = String(r)
  const m = s.match(/Custom\((\d+)\)/) || s.match(/custom program error: 0x([0-9a-f]+)/i)
  if (!m) return -1
  return s.includes("0x") && !s.includes("Custom(") ? parseInt(m[1], 16) : Number(m[1])
}
async function expectOk(p: Promise<any>, label: string) {
  const res = await p
  if (res.result) throw new Error(`${label} failed: ${res.result}\n${(res.meta?.logMessages || []).join("\n")}`)
  return res
}
async function expectCustom(p: Promise<any>, code: number, label: string) {
  const res = await p
  expect(res.result, `${label} should fail`).to.not.equal(null)
  expect(customErr(res), `${label}: ${res.result}`).to.equal(code)
}
async function expectFail(p: Promise<any>, label: string, logIncludes?: string) {
  const res = await p
  expect(res.result, `${label} should fail`).to.not.equal(null)
  if (logIncludes) expect((res.meta?.logMessages || []).join("\n")).to.include(logIncludes)
}

function fund(pk: PublicKey) {
  return { address: pk, info: { lamports: 100_000_000_000, data: Buffer.alloc(0), owner: SystemProgram.programId, executable: false } }
}
function token2022Mint(authority: PublicKey) {
  const d = Buffer.alloc(82)
  d.writeUInt32LE(1, 0); authority.toBuffer().copy(d, 4) // mint_authority = Some
  d.writeBigUInt64LE(0n, 36); d[44] = 9; d[45] = 1       // supply, decimals, initialized
  return d
}
function token2022Account(mint: PublicKey, owner: PublicKey) {
  const d = Buffer.alloc(165)
  mint.toBuffer().copy(d, 0); owner.toBuffer().copy(d, 32)
  d[108] = 1 // AccountState::Initialized
  return d
}

// ── PoA Trust error codes (HandshakeError, 6000 + index) ────────────────────
const E = { UnauthorizedSigner: 6004, AlreadyFinalized: 6005, AlreadyRevoked: 6006, ProtocolPaused: 6013 }
// ── jett-vault error codes (VaultError, 6000 + index) ───────────────────────
const V = { VaultPaused: 6000, AttestationRevoked: 6015, UnauthorizedAaronOperator: 6026, Deprecated: 6027 }

describe("pq-review: PoA Trust claimed controls (bankrun)", () => {
  let ctx: ProgramTestContext
  const authority = Keypair.generate()
  const user = Keypair.generate()
  const stranger = Keypair.generate()
  const config = pda([Buffer.from("protocol-config")], TRUST_ID)
  const userEntropy = pda([Buffer.from("user-entropy"), user.publicKey.toBuffer()], TRUST_ID)
  const optxMint = Keypair.generate().publicKey
  const userOptx = Keypair.generate().publicKey
  const legacyMint = Keypair.generate().publicKey

  const hsPda = (hid: Buffer) => pda([Buffer.from("handshake"), user.publicKey.toBuffer(), hid], TRUST_ID)
  const attPda = (hid: Buffer) => pda([Buffer.from("attestation"), user.publicKey.toBuffer(), hid], TRUST_ID)

  const ixInit = () => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(authority.publicKey, true, true), meta(config, false, true), meta(legacyMint), meta(legacyMint), meta(optxMint), meta(SystemProgram.programId)],
    data: Buffer.concat([disc("initialize"), u64(222), u8(1), u64(1), u64(1000)]) })
  const ixUserEntropy = () => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(user.publicKey, true, true), meta(userEntropy, false, true), meta(SystemProgram.programId)],
    data: disc("create_user_entropy") })
  const ixInitiate = (hid: Buffer) => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(user.publicKey, true, true), meta(hsPda(hid), false, true), meta(config, false, true), meta(SystemProgram.programId)],
    data: Buffer.concat([disc("initiate_handshake"), hid]) })
  const ixGaze = (hid: Buffer) => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(user.publicKey, true), meta(hsPda(hid), false, true), meta(config)],
    data: Buffer.concat([disc("submit_gaze_attestation"), h32("tensor"), i16x3([1, 2, 3]), i16x3([4, 5, 6]), i16x3([7, 8, 9]), u64(300), u64(100)]) })
  const ixCompute = (hid: Buffer) => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(user.publicKey, true), meta(hsPda(hid), false, true), meta(config)],
    data: Buffer.concat([disc("submit_compute_proof"), h32("compute"), u8(2), u8(1), u64(42), u64(100)]) })
  const ixFinalize = (hid: Buffer) => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(user.publicKey, true, true), meta(hsPda(hid), false, true), meta(attPda(hid), false, true), meta(userEntropy, false, true), meta(config, false, true), meta(SystemProgram.programId)],
    data: disc("finalize_attestation") })
  const ixRevoke = (signer: PublicKey, hid: Buffer) => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(signer, true), meta(attPda(hid), false, true), meta(config)],
    data: disc("revoke_attestation") })
  const ixClose = (hid: Buffer) => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(user.publicKey, true, true), meta(hsPda(hid), false, true)],
    data: disc("close_handshake") })
  const ixPause = (paused: boolean) => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(authority.publicKey, true), meta(config, false, true)],
    data: Buffer.concat([disc("set_paused"), bool(paused)]) })
  const ixMint = (amount: number) => new TransactionInstruction({ programId: TRUST_ID,
    keys: [meta(user.publicKey, true, true), meta(userEntropy, false, true), meta(config, false, true), meta(optxMint, false, true), meta(userOptx, false, true), meta(TOKEN_2022_ID)],
    data: Buffer.concat([disc("mint_optx"), u64(amount)]) })

  async function fullHandshake(hid: Buffer) {
    await expectOk(send(ctx, [ixInitiate(hid)], [user]), "initiate")
    await expectOk(send(ctx, [ixGaze(hid)], [user]), "gaze")
    await expectOk(send(ctx, [ixCompute(hid)], [user]), "compute")
  }
  async function readAccount(pk: PublicKey) { return { data: Buffer.from((await ctx.banksClient.getAccount(pk))!.data) } }

  before(async () => {
    ctx = await start([{ name: "jtx_optx_devnet_poa_trustjoe", programId: TRUST_ID }], [
      fund(authority.publicKey), fund(user.publicKey), fund(stranger.publicKey),
      { address: optxMint, info: { lamports: 10_000_000, data: token2022Mint(config), owner: TOKEN_2022_ID, executable: false } },
      { address: userOptx, info: { lamports: 10_000_000, data: token2022Account(optxMint, user.publicKey), owner: TOKEN_2022_ID, executable: false } },
    ])
    await expectOk(send(ctx, [ixInit()], [authority]), "initialize")
    await expectOk(send(ctx, [ixUserEntropy()], [user]), "create_user_entropy")
  })

  it("double-finalize: second finalize of the same handshake is rejected", async () => {
    const hid = randomBytes(32)
    await fullHandshake(hid)
    await expectOk(send(ctx, [ixFinalize(hid)], [user]), "finalize #1")
    // Attestation PDA `init` fails first ("already in use") before the
    // handler's finalized/claimed flags are even reached.
    await expectFail(send(ctx, [ixFinalize(hid)], [user]), "finalize #2", "already in use")
    // The finalized flag still guards further submissions on that handshake.
    await expectCustom(send(ctx, [ixGaze(hid)], [user]), E.AlreadyFinalized, "gaze after finalize")
    await expectCustom(send(ctx, [ixCompute(hid)], [user]), E.AlreadyFinalized, "compute after finalize")
  })

  it("replay after close_handshake: same handshake_id can be re-initiated but not re-finalized (T7)", async () => {
    const hid = randomBytes(32)
    await fullHandshake(hid)
    await expectOk(send(ctx, [ixFinalize(hid)], [user]), "finalize")
    await expectOk(send(ctx, [ixClose(hid)], [user]), "close_handshake")
    await fullHandshake(hid) // re-initiate with the SAME id succeeds
    await expectFail(send(ctx, [ixFinalize(hid)], [user]), "re-finalize same id", "already in use")
  })

  it("revoke: owner can revoke once; stranger cannot; allowance is NOT clawed back (T5)", async () => {
    const hid = randomBytes(32)
    await fullHandshake(hid)
    await expectOk(send(ctx, [ixFinalize(hid)], [user]), "finalize")
    const allowanceBefore = (await readAccount(userEntropy)).data.readBigUInt64LE(72)
    expect(allowanceBefore > 0n).to.equal(true)

    await expectCustom(send(ctx, [ixRevoke(stranger.publicKey, hid)], [stranger]), E.UnauthorizedSigner, "stranger revoke")
    await expectOk(send(ctx, [ixRevoke(user.publicKey, hid)], [user]), "owner revoke")
    const att = (await readAccount(attPda(hid))).data
    expect(att[226], "is_valid").to.equal(0)
    expect(att[227], "revoked_at is Some").to.equal(1)
    await expectCustom(send(ctx, [ixRevoke(authority.publicKey, hid)], [authority]), E.AlreadyRevoked, "second revoke")

    const allowanceAfter = (await readAccount(userEntropy)).data.readBigUInt64LE(72)
    expect(allowanceAfter, "documents gap T5: revoke leaves allowance").to.equal(allowanceBefore)
  })

  it("paused: mint_optx and initiate_handshake fail with ProtocolPaused", async () => {
    await expectOk(send(ctx, [ixPause(true)], [authority]), "pause")
    await expectCustom(send(ctx, [ixMint(1)], [user]), E.ProtocolPaused, "mint while paused")
    await expectCustom(send(ctx, [ixInitiate(randomBytes(32))], [user]), E.ProtocolPaused, "initiate while paused")
    await expectCustom(send(ctx, [new TransactionInstruction({ programId: TRUST_ID,
      keys: [meta(stranger.publicKey, true), meta(config, false, true)],
      data: Buffer.concat([disc("set_paused"), bool(false)]) })], [stranger]), E.UnauthorizedSigner, "stranger unpause")
    await expectOk(send(ctx, [ixPause(false)], [authority]), "unpause")
  })
})

describe("pq-review: jett-vault claimed controls (bankrun)", () => {
  let ctx: ProgramTestContext
  const founder = Keypair.generate()
  const s1 = Keypair.generate(), s2 = Keypair.generate(), s3 = Keypair.generate()
  const user = Keypair.generate()
  const outsider = Keypair.generate()
  const vaultConfig = pda([Buffer.from("vault_config")], VAULT_ID)
  const agt = pda([Buffer.from("agt_attestation"), user.publicKey.toBuffer()], VAULT_ID)
  const audit = pda([Buffer.from("aaron_audit"), agt.toBuffer()], VAULT_ID)

  const ixPaused = (signer: PublicKey, paused: boolean) => new TransactionInstruction({ programId: VAULT_ID,
    keys: [meta(signer, true), meta(vaultConfig, false, true)],
    data: Buffer.concat([disc("set_paused"), bool(paused)]) })
  const ixMint = () => new TransactionInstruction({ programId: VAULT_ID,
    keys: [meta(user.publicKey, true), meta(agt, false, true), meta(vaultConfig)],
    data: Buffer.concat([disc("mint_optx"), u64(1)]) })
  const ixAudit = (op: PublicKey) => new TransactionInstruction({ programId: VAULT_ID,
    keys: [meta(op, true, true), meta(agt, false, true), meta(audit, false, true), meta(vaultConfig, false, true), meta(SystemProgram.programId)],
    data: Buffer.concat([disc("aaron_audit"), h32("audit"), u16(1000), u16(1000), u16(1000), u16(1000), h32("notes")]) })
  async function vaultPausedFlag() {
    // VaultConfig: 8 disc + authority 32 + goal 8 + raised_lamports 8 + raised_usdc 8 + donor_count 4|8 ...
    // Read via the program instead of offsets: mint fails with VaultPaused iff paused.
    const res = await send(ctx, [ixMint()], [user])
    return customErr(res) === V.VaultPaused
  }

  before(async () => {
    ctx = await start([{ name: "jett_vault", programId: VAULT_ID }], [
      fund(founder.publicKey), fund(s1.publicKey), fund(s2.publicKey), fund(s3.publicKey), fund(user.publicKey), fund(outsider.publicKey),
    ])
    const now = (await ctx.banksClient.getClock()).unixTimestamp
    await expectOk(send(ctx, [new TransactionInstruction({ programId: VAULT_ID,
      keys: [meta(founder.publicKey, true, true), meta(vaultConfig, false, true), meta(SystemProgram.programId)],
      data: Buffer.concat([disc("initialize_vault"), u64(1_000_000_000), i64(now + 86_400n), i64(now + 172_800n),
        s1.publicKey.toBuffer(), s2.publicKey.toBuffer(), s3.publicKey.toBuffer()]) })], [founder]), "initialize_vault")
    await expectOk(send(ctx, [new TransactionInstruction({ programId: VAULT_ID,
      keys: [meta(user.publicKey, true, true), meta(agt, false, true), meta(vaultConfig, false, true), meta(SystemProgram.programId)],
      data: Buffer.concat([disc("create_agt_attestation"), u64x3([400_000, 350_000, 250_000]), u64x3([333_333, 333_334, 333_333]),
        h32("bio"), u64x3([500_000, 300_000, 200_000]), u8(1)]) })], [user]), "create_agt_attestation")
  })

  it("set_subscription returns Deprecated", async () => {
    await expectCustom(send(ctx, [new TransactionInstruction({ programId: VAULT_ID,
      keys: [meta(user.publicKey, true), meta(agt, false, true), meta(vaultConfig)],
      data: Buffer.concat([disc("set_subscription"), u8(2), u64(100_000_000_000n)]) })], [user]), V.Deprecated, "set_subscription")
  })

  it("aaron_audit: non-member operator rejected, multisig member accepted", async () => {
    await expectCustom(send(ctx, [ixAudit(outsider.publicKey)], [outsider]), V.UnauthorizedAaronOperator, "outsider audit")
    await expectCustom(send(ctx, [ixAudit(founder.publicKey)], [founder]), V.UnauthorizedAaronOperator, "founder (not in roster) audit")
    await expectOk(send(ctx, [ixAudit(s2.publicKey)], [s2]), "member audit")
  })

  it("paused: 2-of-3 pause blocks mint_optx with VaultPaused; one approval is not enough", async () => {
    await expectOk(send(ctx, [ixPaused(s1.publicKey, true)], [s1]), "s1 pause")
    expect(await vaultPausedFlag(), "1 approval must not pause").to.equal(false)
    await expectOk(send(ctx, [ixPaused(s2.publicKey, true)], [s2]), "s2 pause")
    await expectCustom(send(ctx, [ixMint()], [user]), V.VaultPaused, "mint while paused")
    await expectCustom(send(ctx, [ixPaused(outsider.publicKey, false)], [outsider]), 6008, "outsider unpause")
    await expectOk(send(ctx, [ixPaused(s1.publicKey, false)], [s1]), "s1 unpause")
    await expectOk(send(ctx, [ixPaused(s3.publicKey, false)], [s3]), "s3 unpause")
    expect(await vaultPausedFlag()).to.equal(false)
  })

  it("documents T8: an 'unpause' approval counts toward a later 'pause'", async () => {
    await expectOk(send(ctx, [ixPaused(s1.publicKey, false)], [s1]), "s1 votes unpause (no-op intent)")
    await expectOk(send(ctx, [ixPaused(s2.publicKey, true)], [s2]), "s2 votes pause")
    // Only ONE signer asked to pause, yet the vault is now paused.
    expect(await vaultPausedFlag(), "current behaviour: paused with a single pause vote").to.equal(true)
    await expectOk(send(ctx, [ixPaused(s1.publicKey, false)], [s1]), "reset 1")
    await expectOk(send(ctx, [ixPaused(s3.publicKey, false)], [s3]), "reset 2")
  })

  it("revoke: founder revokes the AGT; mint then fails with AttestationRevoked", async () => {
    await expectCustom(send(ctx, [new TransactionInstruction({ programId: VAULT_ID,
      keys: [meta(outsider.publicKey, true), meta(agt, false, true), meta(vaultConfig)],
      data: disc("revoke_attestation") })], [outsider]), 6008, "outsider revoke")
    await expectOk(send(ctx, [new TransactionInstruction({ programId: VAULT_ID,
      keys: [meta(founder.publicKey, true), meta(agt, false, true), meta(vaultConfig)],
      data: disc("revoke_attestation") })], [founder]), "founder revoke")
    await expectCustom(send(ctx, [ixMint()], [user]), V.AttestationRevoked, "mint after revoke")
  })
})
