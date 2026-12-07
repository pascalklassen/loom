// The Agent SDK is imported only by the Claude adapter, in
// apps/server/src/agents/claude/ (docs/decisions/agent-processes.md). Code above
// the agent seam sees neutral events and Waiting points, never the SDK's
// shapes. This flags an import of the SDK anywhere else, tests included, and
// any package.json but the server's that depends on it.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { moduleSpecifiers, repoPath } from "./module-specifiers.mjs";

const sdk = "@anthropic-ai/claude-agent-sdk";
const adapterDir = "apps/server/src/agents/claude/";
const serverManifest = "apps/server/package.json";
const sourceExtensions = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const skippedDirs = new Set(["node_modules", ".tsbuild", "dist", "out", "coverage", "target"]);

/** @param {string} specifier */
const isSdk = (specifier) => specifier === sdk || specifier.startsWith(`${sdk}/`);

/** @param {{ repoRoot: string }} context */
export default function agentSdk({ repoRoot }) {
  const packageDirs = ["apps", "packages"].flatMap((group) =>
    readdirSync(join(repoRoot, group), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(repoRoot, group, entry.name)),
  );

  const importViolations = [
    ...packageDirs.map((dir) => join(dir, "src")),
    join(repoRoot, "e2e"),
    join(repoRoot, "tools"),
  ]
    .flatMap(sourceFiles)
    .map((file) => ({ file, shown: repoPath(repoRoot, file) }))
    .filter(({ shown }) => !shown.startsWith(adapterDir))
    .flatMap(({ file, shown }) =>
      moduleSpecifiers(file)
        .filter(isSdk)
        .map((specifier) => `${shown} imports "${specifier}"`),
    );

  const dependencyViolations = [repoRoot, ...packageDirs]
    .map((dir) => join(dir, "package.json"))
    .filter((manifest) => repoPath(repoRoot, manifest) !== serverManifest)
    .flatMap((manifest) => {
      /** @type {Record<string, Record<string, string> | undefined>} */
      const fields = JSON.parse(readFileSync(manifest, "utf8"));
      return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]
        .flatMap((field) => Object.keys(fields[field] ?? {}))
        .filter(isSdk)
        .map((dependency) => `${repoPath(repoRoot, manifest)} depends on "${dependency}"`);
    });

  return [...importViolations, ...dependencyViolations];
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
