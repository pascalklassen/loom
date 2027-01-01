// `pnpm check:changed`: the checks of `pnpm check`, limited to the workspace
// packages a change touches plus the packages that depend on them.
//
//   pnpm check:changed                               what this branch changed
//   pnpm check:changed --all                         everything, as `pnpm check`
//   pnpm check:changed --part server --shard 1/3     one part of it, or a share of one
//
// A change is every file that differs from the merge base with the base ref
// (default `origin/dev`, or LOOM_CHECK_BASE), committed or not, plus untracked
// files. Markdown and docs/ are ignored. A change outside every package, such
// as root config, the lockfile or tools/, checks everything. A change to the
// web app runs its stories too. Ratchets always run. Run it through pnpm, so
// node_modules/.bin is on PATH.
//
// CI runs the parts beside each other, a machine for each
// (.github/workflows/checks.yml). Together they are the whole check:
//
//   code            format, lint, types, ratchets and every test not named below
//   server          the server's tests
//   stories-light   the stories in the light theme
//   stories-dark    the stories in soft dark

import { spawnSync } from "node:child_process";
import { relative, sep } from "node:path";
import { parseArgs } from "node:util";

/** The parts that are one Vitest project each. Everything else is `code`. */
const projectOfPart = new Map([
  ["server", "@loom/server"],
  ["stories-light", "storybook"],
  ["stories-dark", "storybook-dark"],
]);

const {
  all: checkAll,
  part,
  shard,
} = parseArgs({
  options: {
    all: { type: "boolean", default: false },
    part: { type: "string" },
    shard: { type: "string" },
  },
}).values;
if (part !== undefined && part !== "code" && !projectOfPart.has(part)) {
  fail(`No part ${part}. There are code, ${[...projectOfPart.keys()].join(", ")}.`);
}
if (shard !== undefined && (part === undefined || part === "code")) {
  fail("--shard splits the tests of one part: name server, stories-light or stories-dark.");
}

const repoRoot = git("rev-parse", "--show-toplevel");
const { everything, packages } = checkAll
  ? { everything: true, packages: allPackages() }
  : changedPackages();

if (part === undefined || part === "code") {
  // No folder named means the whole repository, root files included.
  const dirs = everything ? [] : packages.map((pkg) => pkg.dir);
  if (everything || dirs.length > 0) {
    run("oxfmt", ["--check", ...dirs]);
    run("oxlint", ["--deny-warnings", ...dirs]);
    run("tsc", ["-b", ...dirs]);
  }
}

const projects = packages
  // The web app's stories are projects of their own, one per theme.
  .flatMap(({ name }) => (name === "@loom/web" ? [name, "storybook", "storybook-dark"] : [name]))
  // The tests of tools/, which is in no package: a change there checks everything.
  .concat(everything ? ["tools"] : [])
  .filter((project) => part === undefined || partOf(project) === part);
if (projects.length > 0) {
  run("vitest", [
    "run",
    ...projects.flatMap((name) => ["--project", name]),
    ...(shard === undefined ? [] : ["--shard", shard]),
  ]);
} else {
  console.log("No test here is affected.");
}

if (part === undefined || part === "code") run("pnpm", ["run", "ratchets"]);

/** @param {string} project a Vitest project's name */
function partOf(project) {
  for (const [name, its] of projectOfPart) if (its === project) return name;
  return "code";
}

/** What the change touches and what depends on that, or everything. */
function changedPackages() {
  const base = process.env.LOOM_CHECK_BASE ?? "origin/dev";
  const mergeBase = git("merge-base", base, "HEAD");
  const changedFiles = [
    ...lines(git("diff", "--name-only", mergeBase)),
    ...lines(git("ls-files", "--others", "--exclude-standard")),
  ].filter((file) => !file.startsWith("docs/") && !file.endsWith(".md"));

  const all = allPackages();
  const touched = new Set();
  const outside = [];
  for (const file of changedFiles) {
    const owner = all.find((pkg) => file.startsWith(`${pkg.dir}/`));
    if (owner) touched.add(owner.name);
    else outside.push(file);
  }

  if (outside.length > 0) {
    console.log(`Changed outside any package: ${summarize(outside)}. Checking everything.`);
    return { everything: true, packages: all };
  }
  if (touched.size === 0) {
    console.log(`No package changed since ${base}.`);
    return { everything: false, packages: [] };
  }
  const affected = listPackages([...touched].flatMap((name) => ["--filter", `...${name}`]));
  console.log(`Affected: ${affected.map((pkg) => pkg.name).join(", ")}.`);
  return { everything: false, packages: affected };
}

/** Every package but the root. */
function allPackages() {
  return listPackages([]).filter((pkg) => pkg.dir !== "");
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

/** @param {string} message @returns {never} */
function fail(message) {
  console.error(message);
  process.exit(1);
}
