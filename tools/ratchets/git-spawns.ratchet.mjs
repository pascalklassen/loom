// git and gh run only through apps/server/src/git/git-runner.ts, which pins
// the locale, turns prompts off and kills hung calls. This flags, in every app,
// package and end-to-end source file, tests included:
//
// - a child_process call whose command is git or gh;
// - a child_process call whose command is computed, which could be either
//   (a module that spawns computed commands joins `spawners` below);
// - an import of a library that runs git or spawns for you;
// - an import of a ProcessTree implementation (apps/server/src/processes),
//   which spawns whatever it is given, from a module outside `spawners`.
//
// `fork` is left alone: it always runs a Node module.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseSync, Visitor } from "oxc-parser";
import { repoPath } from "./module-specifiers.mjs";

/** Modules allowed to spawn commands they compute, directly or through a ProcessTree. */
const spawners = new Set([
  // `loom serve` runs the server's entry under this same Node (process.execPath),
  // without the IPC channel `fork` would add, so the server prints its own link.
  "apps/cli/src/serve.ts",
  "apps/cli/src/serve.test.ts",
  // Starts and ends `node -e ""` to get a pid nothing runs under.
  "apps/server/src/server-file.test.ts",
  "apps/server/src/agents/agent-choice.ts",
  "apps/server/src/agents/claude/claude-adapter.test.ts",
  "apps/server/src/agents/claude/claude-spawn.test.ts",
  // The stand-in for Claude Code runs the hooks in a test's settings, as Claude Code does.
  "apps/server/src/agents/claude/testing/fake-claude.ts",
  // The person's own setup and check commands, in the platform shell.
  "apps/server/src/commands/shell-command.ts",
  // The Doctor's short host commands: claude, reg, PowerShell.
  "apps/server/src/doctor/host-command.ts",
  "apps/server/src/git/git-runner.ts",
  "apps/server/src/processes/linux-process-tree.ts",
  "apps/server/src/processes/linux-process-tree.test.ts",
  "apps/server/src/processes/posix-process-tree.ts",
  "apps/server/src/processes/posix-process-tree.test.ts",
  "apps/server/src/processes/system-process-tree.ts",
  "apps/server/src/processes/windows-process-tree.ts",
  "apps/server/src/processes/windows-process-tree.test.ts",
  // Starts the built app a second time on a profile it already runs on.
  "e2e/fixtures.ts",
]);
/** The ProcessTree implementations: importing one is spawning. */
const processTrees = new Set([
  "apps/server/src/processes/linux-process-tree.ts",
  "apps/server/src/processes/posix-process-tree.ts",
  "apps/server/src/processes/system-process-tree.ts",
  "apps/server/src/processes/windows-process-tree.ts",
]);
const childProcess = new Set(["child_process", "node:child_process"]);
const spawnFunctions = new Set([
  "spawn",
  "spawnSync",
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
]);
const shellFunctions = new Set(["exec", "execSync"]);
const forbiddenModules = new Set([
  "cross-spawn",
  "execa",
  "zx",
  "simple-git",
  "isomorphic-git",
  "dugite",
  "nodegit",
]);
const gitOrGh = /^(?:.*[\\/])?(?:git|gh)(?:\.exe|\.cmd)?$/i;
const sourceExtensions = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const skippedDirs = new Set(["node_modules", ".tsbuild", "dist", "out", "coverage"]);

/** @param {{ repoRoot: string }} context */
export default function gitSpawns({ repoRoot }) {
  const roots = [
    ...["apps", "packages"].flatMap((group) =>
      readdirSync(join(repoRoot, group), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(repoRoot, group, entry.name, "src")),
    ),
    join(repoRoot, "e2e"),
  ];
  return roots.flatMap((root) =>
    sourceFiles(root).flatMap((file) => {
      const shown = repoPath(repoRoot, file);
      const mayCompute = spawners.has(shown);
      return spawnsIn(file, mayCompute, repoRoot).map((problem) => `${shown} ${problem}`);
    }),
  );
}

/**
 * @param {string} dir
 * @returns {string[]}
 */
function sourceFiles(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(entry.parentPath, entry.name);
    if (entry.isDirectory()) return skippedDirs.has(entry.name) ? [] : sourceFiles(path);
    return sourceExtensions.test(entry.name) ? [path] : [];
  });
}

/**
 * @param {string} file
 * @param {boolean} mayCompute
 * @param {string} repoRoot
 * @returns {string[]}
 */
function spawnsIn(file, mayCompute, repoRoot) {
  const result = parseSync(file, readFileSync(file, "utf8"));
  /** Local name → child_process function, for named imports. */
  /** @type {Map<string, string>} */
  const named = new Map();
  /** @type {Set<string>} */
  const namespaces = new Set();
  /** @type {string[]} */
  const found = [];

  new Visitor({
    ImportDeclaration: (node) => {
      const source = node.source.value;
      if (forbiddenModules.has(source)) found.push(`imports "${source}"`);
      if (!mayCompute && source.startsWith(".")) {
        const target = repoPath(repoRoot, join(dirname(file), source));
        if (processTrees.has(target)) found.push(`imports the process tree "${source}"`);
      }
      if (!childProcess.has(source)) return;
      for (const specifier of node.specifiers) {
        if (specifier.type === "ImportSpecifier") {
          const imported = specifier.imported;
          named.set(
            specifier.local.name,
            imported.type === "Identifier" ? imported.name : imported.value,
          );
        } else {
          namespaces.add(specifier.local.name);
        }
      }
    },
    CallExpression: (node) => {
      const callee = node.callee;
      /** @type {string | undefined} */
      let fn;
      if (callee.type === "Identifier") fn = named.get(callee.name);
      else if (
        callee.type === "MemberExpression" &&
        callee.object.type === "Identifier" &&
        namespaces.has(callee.object.name) &&
        !callee.computed &&
        callee.property.type === "Identifier"
      ) {
        fn = callee.property.name;
      }
      if (!fn || !spawnFunctions.has(fn)) return;

      const command = literalText(node.arguments[0]);
      if (command === null) {
        if (!mayCompute) found.push(`calls ${fn}() with a computed command`);
        return;
      }
      const program = shellFunctions.has(fn) ? (command.trim().split(/\s+/)[0] ?? "") : command;
      if (gitOrGh.test(program.replaceAll(/["']/g, ""))) {
        found.push(`runs ${program} through ${fn}(); use git/git-runner.ts`);
      }
    },
  }).visit(result.program);
  return found;
}

/**
 * The text of a string literal, or of a template's leading text up to its
 * first substitution; null for anything else.
 *
 * @param {unknown} node
 * @returns {string | null}
 */
function literalText(node) {
  const value =
    /** @type {{ type?: string, value?: unknown, quasis?: { value: { cooked?: string | null } }[], expressions?: unknown[] }} */ (
      node
    );
  if (value?.type === "Literal" && typeof value.value === "string") return value.value;
  if (value?.type === "TemplateLiteral" && value.quasis?.[0]) {
    const head = value.quasis[0].value.cooked ?? "";
    // `${git} status` names its program in the substitution: computed.
    if ((value.expressions?.length ?? 0) > 0 && head.trim() === "") return null;
    return head;
  }
  return null;
}
