#!/usr/bin/env node
// Repo hygiene check, ported from jettoptx/augment-bot test/repo-hygiene.test.js.
// Fails if a burned or restricted address (EFvg, 5ct4, GtAk; full or shortened)
// appears anywhere in the repo except the HANDOVER history docs and this checker.
// Also fails if a private key block is committed.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

// Prefixes only, so the checker itself does not carry the full addresses.
const FORBIDDEN_PREFIXES = ["EFvg", "5ct4", "GtAk"];

// History notes that are allowed to mention these addresses.
// Files allowed to mention the restricted prefixes, and why.
const ALLOWED = new Map([
  // History notes. Full addresses are shortened here to EFvg… / GtAk…, but the
  // prefixes remain as the historical record, including the "Do not use" note.
  ["docs/HANDOVER-ASSURE-2026-07-27.md", "handover history notes"],
  // Left unchanged on purpose: its comment records the 2026-07-27 upgrade
  // authority for build context. Exempted explicitly rather than edited.
  ["Anchor.toml", "historical build comment, intentionally unchanged"],
  // The checker names the prefixes it looks for.
  ["scripts/repo-hygiene.mjs", "the checker itself"],
]);

const SKIP_DIRS = new Set([".git", "node_modules", "target", "dist", ".anchor", "test-ledger"]);

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(path, files);
    } else {
      files.push(path);
    }
  }
  return files;
}

const failures = [];
for (const file of walk(ROOT)) {
  const rel = relative(ROOT, file).split(sep).join("/");
  const buf = readFileSync(file);
  if (buf.includes(0)) continue; // binary
  const text = buf.toString("utf8");
  if (/BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY/.test(text)) {
    failures.push(`${rel}: looks like a private key`);
  }
  if (ALLOWED.has(rel)) continue;
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    for (const prefix of FORBIDDEN_PREFIXES) {
      if (line.includes(prefix)) failures.push(`${rel}:${i + 1}: contains restricted address prefix ${prefix}`);
    }
  });
}

if (failures.length) {
  console.error("Repo hygiene check failed:");
  for (const f of failures) console.error("  " + f);
  process.exit(1);
}
console.log("Repo hygiene check passed.");
