// The server runs under plain Node as well as Electron, so it never depends on
// or imports `electron`. Desktop lists @loom/server only to find the server's
// built entry; it never imports server modules (docs/decisions/one-wire.md).
// The `loom` command (apps/cli) imports neither the server nor electron.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { moduleSpecifiers, repoPath, shippedSourceFiles } from "./module-specifiers.mjs";

/** @param {{ repoRoot: string }} context */
export default function processBoundaries({ repoRoot }) {
  return [
    ...violations(repoRoot, "apps/server", (specifier) => isPackage(specifier, "electron")),
    ...violations(repoRoot, "apps/desktop", (specifier) => isPackage(specifier, "@loom/server")),
    // The `loom` command runs the server's built entry and talks HTTP to it.
    ...violations(
      repoRoot,
      "apps/cli",
      (specifier) => isPackage(specifier, "@loom/server") || isPackage(specifier, "electron"),
    ),
  ];
}

/**
 * @param {string} specifier
 * @param {string} name
 */
function isPackage(specifier, name) {
  return specifier === name || specifier.startsWith(`${name}/`);
}

/**
 * Imports in a package's shipped source and tests, plus, for the server, any
 * manifest entry naming electron.
 *
 * @param {string} repoRoot
 * @param {string} dir
 * @param {(specifier: string) => boolean} forbidden
 */
function violations(repoRoot, dir, forbidden) {
  const srcDir = join(repoRoot, dir, "src");
  const found = shippedSourceFiles(srcDir).flatMap((file) =>
    moduleSpecifiers(file)
      .filter(forbidden)
      .map((specifier) => `${repoPath(repoRoot, file)} imports "${specifier}"`),
  );

  const manifestPath = join(repoRoot, dir, "package.json");
  /** @type {Record<string, Record<string, string> | undefined>} */
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (dir === "apps/server") {
    for (const field of [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ]) {
      for (const dependency of Object.keys(manifest[field] ?? {})) {
        if (forbidden(dependency)) {
          found.push(`${repoPath(repoRoot, manifestPath)} lists "${dependency}" in ${field}`);
        }
      }
    }
  }
  return found;
}
