// Ratchet runner. Each `*.ratchet.mjs` beside this file default-exports a
// function that returns a list of violation strings. Its `*.baseline.txt`
// lists the violations still allowed, one per line, and may only shrink.
//
//   node tools/ratchets/run.mjs [--update] [name...]
//
// A violation missing from the baseline fails the run. A baseline entry that no
// longer occurs also fails, so a fixed violation cannot come back unnoticed:
// `--update` removes it. `--update` never adds an entry.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ratchetDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(ratchetDir, "..", "..");
const suffix = ".ratchet.mjs";

const args = process.argv.slice(2);
const update = args.includes("--update");
const only = args.filter((arg) => !arg.startsWith("--"));

const available = readdirSync(ratchetDir)
  .filter((file) => file.endsWith(suffix))
  .map((file) => file.slice(0, -suffix.length))
  .toSorted();

const unknown = only.filter((name) => !available.includes(name));
if (unknown.length > 0) {
  console.error(`Unknown ratchet: ${unknown.join(", ")}. Known: ${available.join(", ")}.`);
  process.exit(1);
}

let failed = false;
for (const name of only.length > 0 ? only : available) {
  if (!(await runRatchet(name))) failed = true;
}
process.exit(failed ? 1 : 0);

/**
 * @param {string} name
 * @returns {Promise<boolean>} whether the ratchet holds
 */
async function runRatchet(name) {
  /** @type {{ default: (context: { repoRoot: string }) => string[] | Promise<string[]> }} */
  const ratchet = await import(pathToFileURL(join(ratchetDir, name + suffix)).href);
  const found = [...new Set(await ratchet.default({ repoRoot }))].toSorted();

  const baselinePath = join(ratchetDir, `${name}.baseline.txt`);
  const baseline = readBaseline(baselinePath);
  const allowed = new Set(baseline);
  const current = new Set(found);
  const added = found.filter((violation) => !allowed.has(violation));
  const fixed = baseline.filter((violation) => !current.has(violation));
  const shownPath = relative(repoRoot, baselinePath).replaceAll("\\", "/");

  if (added.length > 0) {
    console.error(`✗ ${name}: ${added.length} new violation(s)`);
    for (const violation of added) console.error(`    ${violation}`);
    if (update) console.error(`  --update only removes entries; ${shownPath} is unchanged.`);
    return false;
  }

  if (fixed.length > 0 && !update) {
    console.error(`✗ ${name}: ${fixed.length} baseline entr(ies) no longer occur`);
    for (const violation of fixed) console.error(`    ${violation}`);
    console.error(`  Run \`pnpm ratchets --update\` to remove them from ${shownPath}.`);
    return false;
  }

  if (fixed.length > 0 || (update && !existsSync(baselinePath))) {
    writeFileSync(baselinePath, found.map((violation) => `${violation}\n`).join(""));
    console.log(`✓ ${name}: baseline now ${found.length} entr(ies), ${fixed.length} removed`);
    return true;
  }

  console.log(`✓ ${name}: ${found.length} known violation(s)`);
  return true;
}

/**
 * @param {string} path
 * @returns {string[]}
 */
function readBaseline(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
