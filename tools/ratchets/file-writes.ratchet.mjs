// Every file Loom writes outside SQLite goes through writeFileAtomic
// (apps/server/src/atomic-file.ts; apps/desktop/src/main/atomic-file.ts in the
// desktop shell), so a crash never leaves a torn file. This flags the fs
// functions that write or replace a file anywhere else in the server and the
// desktop shell. Tests may write fixtures directly.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSync, Visitor } from "oxc-parser";
import { repoPath, shippedSourceFiles } from "./module-specifiers.mjs";

const scannedDirs = ["apps/server/src", "apps/desktop/src"];
const allowed = new Set([
  "apps/server/src/atomic-file.ts",
  // The desktop shell's own, since main can't import the server's.
  "apps/desktop/src/main/atomic-file.ts",
  // Copies the person's own gitignored files into a new Worktree, as they are.
  "apps/server/src/worktrees/worktree-include.ts",
]);
const fsModules = new Set(["fs", "node:fs", "fs/promises", "node:fs/promises"]);
const writers = new Set([
  "writeFile",
  "writeFileSync",
  "appendFile",
  "appendFileSync",
  "createWriteStream",
  "rename",
  "renameSync",
  "copyFile",
  "copyFileSync",
  "cp",
  "cpSync",
]);

/** @param {{ repoRoot: string }} context */
export default function fileWrites({ repoRoot }) {
  return scannedDirs.flatMap((dir) =>
    shippedSourceFiles(join(repoRoot, dir))
      .map((file) => ({ file, shown: repoPath(repoRoot, file) }))
      .filter(({ shown }) => !allowed.has(shown))
      .flatMap(({ file, shown }) =>
        writesIn(file).map((name) => `${shown} writes a file with ${name}()`),
      ),
  );
}

/**
 * Names of fs writers a file imports, or calls through an fs namespace.
 *
 * @param {string} file
 * @returns {string[]}
 */
function writesIn(file) {
  const result = parseSync(file, readFileSync(file, "utf8"));
  /** @type {Set<string>} */
  const namespaces = new Set();
  /** @type {string[]} */
  const found = [];

  new Visitor({
    ImportDeclaration: (node) => {
      if (!fsModules.has(node.source.value)) return;
      for (const specifier of node.specifiers) {
        if (specifier.type === "ImportSpecifier") {
          const imported = specifier.imported;
          const name = imported.type === "Identifier" ? imported.name : imported.value;
          if (writers.has(name)) found.push(name);
        } else {
          namespaces.add(specifier.local.name);
        }
      }
    },
    MemberExpression: (node) => {
      if (node.object.type !== "Identifier" || !namespaces.has(node.object.name)) return;
      const property = /** @type {{ name?: string, value?: unknown }} */ (node.property);
      const name = node.computed ? property.value : property.name;
      if (typeof name === "string" && writers.has(name)) found.push(name);
    },
  }).visit(result.program);
  return found;
}
