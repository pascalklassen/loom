// `pnpm check:changed`: the checks of `pnpm check`, limited to the workspace
// packages a change touches plus the packages that depend on them.
//
// A change is every file that differs from the merge base with the base ref
// (default `origin/dev`, or LOOM_CHECK_BASE), committed or not, plus untracked
// files. Markdown and docs/ are ignored. A change outside every package, such
// as root config, the lockfile or tools/, runs the full `pnpm check`. A change
// to the web app runs its stories too. Ratchets always run. Run it through
// pnpm, so node_modules/.bin is on PATH. CI runs it on every PR into dev.

import { spawnSync } from "node:child_process";
import { relative, sep } from "node:path";

const base = process.env.LOOM_CHECK_BASE ?? "origin/dev";
const repoRoot = git("rev-parse", "--show-toplevel");

const mergeBase = git("merge-base", base, "HEAD");
const changedFiles = [
  ...lines(git("diff", "--name-only", mergeBase)),
  ...lines(git("ls-files", "--others", "--exclude-standard")),
].filter((file) => !file.startsWith("docs/") && !file.endsWith(".md"));

const packages = listPackages([]).filter((pkg) => pkg.dir !== "");
const touched = new Set();
const outside = [];
for (const file of changedFiles) {
  const owner = packages.find((pkg) => file.startsWith(`${pkg.dir}/`));
  if (owner) touched.add(owner.name);
  else outside.push(file);
}

if (outside.length > 0) {
  console.log(`Changed outside any package: ${summarize(outside)}. Running the full check.`);
  run("pnpm", ["run", "check"]);
  process.exit(0);
}

if (touched.size === 0) {
  console.log(`No package changed since ${base}. Running ratchets only.`);
  run("pnpm", ["run", "ratchets"]);
  process.exit(0);
}

const affected = listPackages([...touched].flatMap((name) => ["--filter", `...${name}`]));
const dirs = affected.map((pkg) => pkg.dir);
console.log(`Checking ${affected.map((pkg) => pkg.name).join(", ")}.`);

run("oxfmt", ["--check", ...dirs]);
run("oxlint", ["--deny-warnings", ...dirs]);
run("tsc", ["-b", ...dirs]);
// The web app's stories are projects of their own, one per theme.
const projects = affected.flatMap((pkg) =>
  pkg.name === "@loom/web" ? [pkg.name, "storybook", "storybook-dark"] : [pkg.name],
);
run("vitest", ["run", ...projects.flatMap((name) => ["--project", name])]);
run("pnpm", ["run", "ratchets"]);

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
