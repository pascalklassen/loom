// `pnpm check` and `pnpm check:changed`: everything a change has to pass on one
// machine, or with a part's name only that part, as CI runs them side by side
// (docs/adr/0003-two-tier-ci.md).
//
//   pnpm check [part [shard]]            of the whole repository
//   pnpm check:changed [part [shard]]    of what a change touches
//
// The parts, which are all of it together:
//
//   static          format, lint, types and ratchets
//   tests           every Vitest project but the stories
//   stories-light   every story as a test, in light
//   stories-dark    and in soft dark
//
// A shard such as `1/2` is one of so many equal parts of a part that runs tests.
//
// check:changed limits this to the workspace packages a change touches plus the
// packages that depend on them. A change is every file that differs from the merge
// base with the base ref (default `origin/dev`, or LOOM_CHECK_BASE), committed or
// not, plus untracked files. Markdown and docs/ are ignored. A change outside every
// package, such as root config, the lockfile or tools/, runs everything. A change to
// the web app runs its stories too. Ratchets always run. Run it through pnpm, so
// node_modules/.bin is on PATH.

import { spawnSync } from "node:child_process";
import { relative, sep } from "node:path";
import { parseArgs } from "node:util";

/**
 * The Vitest project of the stories in each theme, by the part that runs it.
 *
 * @type {Record<string, string>}
 */
const storyProjects = { "stories-light": "storybook", "stories-dark": "storybook-dark" };
const parts = ["static", "tests", ...Object.keys(storyProjects)];

const {
  values: { changed },
  positionals: [part, shard, ...rest],
} = parseArgs({
  allowPositionals: true,
  options: { changed: { type: "boolean", default: false } },
});
if (part !== undefined && !parts.includes(part)) {
  fail(`There is no part ${part}. The parts are ${parts.join(", ")}.`);
}
if (rest.length > 0 || (shard !== undefined && (part === "static" || !/^\d+\/\d+$/.test(shard)))) {
  fail("After a part that runs tests comes one shard, such as 1/2, and nothing else.");
}

/** The packages to check, which may be none; null for everything. */
const packages = changed ? whatChanged() : null;

if (part === undefined || part === "static") checkStatic();
if (part !== "static") runTests();

function checkStatic() {
  if (packages === null || packages.length > 0) {
    const dirs = packages?.map(({ dir }) => dir) ?? [];
    run("oxfmt", ["--check", ...dirs]);
    run("oxlint", ["--deny-warnings", ...dirs]);
    run("tsc", ["-b", ...dirs]);
  }
  run("pnpm", ["run", "ratchets"]);
}

function runTests() {
  const projects = projectsToRun();
  if (projects === null) {
    console.log("Nothing that changed has tests in this part.");
    return;
  }
  run("vitest", [
    "run",
    ...projects.flatMap((name) => ["--project", name]),
    ...(shard ? ["--shard", shard] : []),
    // Of a few packages there may be fewer test files than shards.
    ...(shard && packages ? ["--passWithNoTests"] : []),
  ]);
}

/**
 * Vitest's `--project` filters: none for every project, null when there is nothing to run.
 *
 * @returns {string[] | null}
 */
function projectsToRun() {
  const hasTests = part === undefined || part === "tests";
  const stories = Object.entries(storyProjects)
    .filter(([name]) => part === undefined || part === name)
    .map(([, project]) => project);
  if (packages === null) {
    if (part === undefined) return [];
    // By what they aren't, so that a new package's tests are among them.
    return hasTests ? Object.values(storyProjects).map((name) => `!${name}`) : stories;
  }
  const projects = [
    ...(hasTests ? packages.map(({ name }) => name) : []),
    ...(packages.some(({ name }) => name === "@loom/web") ? stories : []),
  ];
  return projects.length > 0 ? projects : null;
}

/**
 * The packages a change can affect; null when that is everything.
 *
 * @returns {{ name: string, dir: string }[] | null}
 */
function whatChanged() {
  const base = process.env.LOOM_CHECK_BASE ?? "origin/dev";
  const mergeBase = git("merge-base", base, "HEAD");
  const files = [
    ...lines(git("diff", "--name-only", mergeBase)),
    ...lines(git("ls-files", "--others", "--exclude-standard")),
  ].filter((file) => !file.startsWith("docs/") && !file.endsWith(".md"));

  const all = listPackages([]).filter((pkg) => pkg.dir !== "");
  const touched = new Set();
  const outside = [];
  for (const file of files) {
    const owner = all.find((pkg) => file.startsWith(`${pkg.dir}/`));
    if (owner) touched.add(owner.name);
    else outside.push(file);
  }

  if (outside.length > 0) {
    console.log(`Changed outside any package: ${summarize(outside)}. Checking everything.`);
    return null;
  }
  if (touched.size === 0) {
    console.log(`No package changed since ${base}.`);
    return [];
  }
  const affected = listPackages([...touched].flatMap((name) => ["--filter", `...${name}`]));
  console.log(`Checking ${affected.map((pkg) => pkg.name).join(", ")}.`);
  return affected;
}

/**
 * Workspace packages as `{ name, dir }`, dir relative to the repository root
 * with forward slashes ("" for the root).
 *
 * @param {string[]} filters pnpm --filter arguments; none means every package
 * @returns {{ name: string, dir: string }[]}
 */
function listPackages(filters) {
  const recursive = filters.length > 0 ? filters : ["--recursive"];
  const output = capture("pnpm", [...recursive, "ls", "--json", "--depth", "-1"]);
  /** @type {{ name: string, path: string }[]} */
  const parsed = JSON.parse(output);
  const repoRoot = git("rev-parse", "--show-toplevel");
  return parsed.map(({ name, path }) => ({
    name,
    dir: relative(repoRoot, path).split(sep).join("/"),
  }));
}

/** @param {string[]} args */
function git(...args) {
  return capture("git", args).trim();
}

/** @param {string} text */
function lines(text) {
  return text.split("\n").filter((line) => line.length > 0);
}

/** @param {string[]} files */
function summarize(files) {
  const shown = files.slice(0, 3).join(", ");
  return files.length > 3 ? `${shown} and ${files.length - 3} more` : shown;
}

/**
 * @param {string} command
 * @param {string[]} args
 */
function capture(command, args) {
  const result = spawn(command, args, { encoding: "utf8" });
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    console.error(`\`${command} ${args.join(" ")}\` failed.`);
    process.exit(1);
  }
  return String(result.stdout);
}

/**
 * Runs a check with inherited output and stops at the first failure.
 *
 * @param {string} command
 * @param {string[]} args
 */
function run(command, args) {
  console.log(`\n› ${command} ${args.join(" ")}`);
  const result = spawn(command, args, { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** @param {string} message @returns {never} */
function fail(message) {
  console.error(message);
  process.exit(1);
}

/**
 * On Windows, pnpm and the node_modules/.bin tools are `.cmd` shims, which
 * only start through a shell, and Node rejects an argument list combined with
 * a shell. So the command line is joined here. Every argument is a path, a
 * package name or a flag; one holding a space is quoted.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {import("node:child_process").SpawnSyncOptions} options
 */
function spawn(command, args, options) {
  if (process.platform !== "win32") return spawnSync(command, args, options);
  const quoted = args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg));
  return spawnSync([command, ...quoted].join(" "), { ...options, shell: true });
}
