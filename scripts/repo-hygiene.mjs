#!/usr/bin/env node
// Repo hygiene check, ported from jettoptx/augment-bot test/repo-hygiene.test.js.
// Fails if a burned or restricted address (EFvg, 5ct4, GtAk; full or shortened)
// appears anywhere in the repo. Also fails if a private key block is committed.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

// Prefixes only, so the checker itself does not carry the full addresses.
const FORBIDDEN_PREFIXES = ["EFvg", "5ct4", "GtAk"];

// The only exempt file is the checker itself, because it names the prefixes.
const CHECKER = "scripts/repo-hygiene.mjs";

// The HANDOVER history doc may keep the shortened history forms "EFvg…" and
// "GtAk…" (prefix followed by the ellipsis character). Any longer form, such as
// a full address, still fails there, and "5ct4" fails there in any form.
const HANDOVER = "docs/HANDOVER-ASSURE-2026-07-27.md";
const SHORTENED_OK = new Set(["EFvg", "GtAk"]);
const BASE58 = /[1-9A-HJ-NP-Za-km-z]/;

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

// Returns true when the occurrence at index i is an allowed shortened history form.
function isAllowedShortForm(rel, line, i, prefix) {
  if (rel !== HANDOVER || !SHORTENED_OK.has(prefix)) return false;
  const rest = line.slice(i + prefix.length);
  if (!rest.startsWith("\u2026")) return false;
  const after = rest.slice(1);
  return after.length === 0 || !BASE58.test(after[0]);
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
  if (rel === CHECKER) continue;
  text.split("\n").forEach((line, n) => {
    for (const prefix of FORBIDDEN_PREFIXES) {
      let i = line.indexOf(prefix);
      while (i !== -1) {
        if (!isAllowedShortForm(rel, line, i, prefix)) {
          failures.push(`${rel}:${n + 1}: contains restricted address prefix ${prefix}`);
        }
        i = line.indexOf(prefix, i + prefix.length);
      }
    }
  });
}

if (failures.length) {
  console.error("Repo hygiene check failed:");
  for (const f of failures) console.error("  " + f);
  process.exit(1);
}
console.log("Repo hygiene check passed.");
