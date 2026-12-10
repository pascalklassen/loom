// Checks a release's files against the feeds electron-updater reads (plan
// step 7.7, docs/decisions/stack-and-tooling.md, "Packaging"): every platform's
// files are there, and each feed names this version and the exact size and
// sha512 of its files. The release workflow runs it on the files the builds
// made, and again on what it downloads from the draft before publishing.
//
//   node tools/scripts/verify-release.mjs <folder> <version>

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Each platform's feed and the files it describes, installer first. */
const platforms = [
  {
    feed: "latest.yml",
    files: (/** @type {string} */ version) => [
      `Loom-Setup-${version}.exe`,
      `Loom-Setup-${version}.exe.blockmap`,
    ],
  },
  {
    feed: "latest-linux.yml",
    files: (/** @type {string} */ version) => [`Loom_${version}_amd64.deb`],
  },
];

/**
 * The parts of an electron-builder feed this checks. Its layout is fixed:
 * top-level `key: value` lines and a `files:` list of `- url:` entries.
 *
 * @param {string} text
 */
function parseFeed(text) {
  /** @type {Record<string, string>} */
  const top = {};
  /** @type {Record<string, string>[]} */
  const files = [];
  let inFiles = false;
  for (const line of text.split(/\r?\n/)) {
    const entry = /^\s*-\s+(\w+):\s*(.*)$/.exec(line);
    const nested = /^\s+(\w+):\s*(.*)$/.exec(line);
    const plain = /^(\w+):\s*(.*)$/.exec(line);
    if (plain) {
      inFiles = plain[1] === "files";
      if (!inFiles) top[plain[1] ?? ""] = unquote(plain[2] ?? "");
    } else if (inFiles && entry) {
      files.push({ [entry[1] ?? ""]: unquote(entry[2] ?? "") });
    } else if (inFiles && nested && files.length > 0) {
      const last = files.at(-1) ?? {};
      last[nested[1] ?? ""] = unquote(nested[2] ?? "");
    }
  }
  return { top, files };
}

/** @param {string} value */
function unquote(value) {
  return value.trim().replace(/^'(.*)'$/, "$1");
}

/** @param {string} path */
function sha512(path) {
  return createHash("sha512").update(readFileSync(path)).digest("base64");
}

/**
 * The problems with `folder`'s files for `version`; empty when all is well.
 *
 * @param {string} folder
 * @param {string} version
 * @returns {string[]}
 */
function releaseProblems(folder, version) {
  const problems = [];
  for (const platform of platforms) {
    const names = platform.files(version);
    for (const name of [platform.feed, ...names]) {
      if (!existsSync(join(folder, name))) problems.push(`${name} is missing`);
    }
    if (!existsSync(join(folder, platform.feed))) continue;
    const { top, files } = parseFeed(readFileSync(join(folder, platform.feed), "utf8"));
    const installer = names[0] ?? "";
    if (top.version !== version) {
      problems.push(`${platform.feed} names version ${top.version}, not ${version}`);
    }
    if (top.path !== installer) {
      problems.push(`${platform.feed} points at ${top.path}, not ${installer}`);
    }
    const listed = files.find((file) => file.url === installer);
    if (!listed) problems.push(`${platform.feed} doesn't list ${installer}`);
    if (!existsSync(join(folder, installer))) continue;
    const digest = sha512(join(folder, installer));
    const size = String(statSync(join(folder, installer)).size);
    if (top.sha512 !== digest) problems.push(`${installer}'s sha512 isn't ${platform.feed}'s`);
    if (listed && listed.sha512 !== digest) {
      problems.push(`${installer}'s sha512 isn't the one ${platform.feed} lists`);
    }
    if (listed && listed.size !== size) {
      problems.push(`${installer} has ${size} bytes; ${platform.feed} says ${listed.size}`);
    }
  }
  return problems;
}

const [folder, version] = process.argv.slice(2);
if (!folder || !version) {
  console.error("Usage: node tools/scripts/verify-release.mjs <folder> <version>");
  process.exit(2);
}
const problems = releaseProblems(folder, version);
for (const problem of problems) console.error(`✗ ${problem}`);
if (problems.length > 0) process.exit(1);
console.log(`Verified Loom ${version}'s files in ${folder} against both feeds.`);
