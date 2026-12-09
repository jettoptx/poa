// Local-only size/timing probe. Generates throwaway in-memory keys; prints sizes. No network, no files.
// Run: node bench/mldsa-sizes.mjs   (needs Node >= 24.7 with OpenSSL >= 3.5)
import crypto from "node:crypto";
const msg = Buffer.alloc(196, 7);
const out = { node: process.version, openssl: process.versions.openssl, results: {} };
for (const alg of ["ml-dsa-44", "ml-dsa-65", "ml-dsa-87", "ed25519"]) {
  try {
    const { publicKey, privateKey } = crypto.generateKeyPairSync(alg);
    const pubRaw = publicKey.export({ format: "jwk" });
    const pubSpki = publicKey.export({ type: "spki", format: "der" });
    let t0 = process.hrtime.bigint();
    const N = 200;
    let sig;
    for (let i = 0; i < N; i++) sig = crypto.sign(null, msg, privateKey);
    let t1 = process.hrtime.bigint();
    let ok = true;
    for (let i = 0; i < N; i++) ok = ok && crypto.verify(null, msg, publicKey, sig);
    let t2 = process.hrtime.bigint();
    const rawPubLen = pubRaw.x ? Buffer.from(pubRaw.x, "base64url").length : (pubRaw.pub ? Buffer.from(pubRaw.pub, "base64url").length : null);
    out.results[alg] = { sig_bytes: sig.length, pub_raw_bytes: rawPubLen, pub_spki_der_bytes: pubSpki.length,
      sign_us: Number(t1 - t0) / N / 1000, verify_us: Number(t2 - t1) / N / 1000, verified: ok };
  } catch (e) { out.results[alg] = { error: String(e.message) }; }
}
console.log(JSON.stringify(out, null, 2));
