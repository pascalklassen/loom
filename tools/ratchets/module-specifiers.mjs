// Shared by ratchets: find source files and the modules they import.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseSync, Visitor } from "oxc-parser";

const sourceExtensions = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const testFile = /\.(?:test|spec)\.[^.]+$/;
const skippedDirs = new Set(["node_modules", ".tsbuild", "dist", "out", "coverage"]);

/**
 * Source files under `dir`, excluding tests and build output.
 *
 * @param {string} dir absolute directory
 * @returns {string[]} absolute file paths
 */
export function shippedSourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(entry.parentPath, entry.name);
    if (entry.isDirectory()) return skippedDirs.has(entry.name) ? [] : shippedSourceFiles(path);
    return sourceExtensions.test(entry.name) && !testFile.test(entry.name) ? [path] : [];
  });
}

/**
 * Every module a file names: static and dynamic imports, re-exports,
 * `require()`, `import x = require()` and `import("x")` types. A dynamic
 * import of a computed value is reported as `<computed>`.
 *
 * @param {string} file absolute path
 * @returns {string[]}
 */
export function moduleSpecifiers(file) {
  const result = parseSync(file, readFileSync(file, "utf8"));
  if (result.errors.length > 0) {
    throw new Error(`Cannot parse ${file}: ${result.errors[0]?.message}`);
  }

  /** @type {string[]} */
  const found = [];
  /** @param {unknown} node */
  const add = (node) => {
    const literal = /** @type {{ type?: string, value?: unknown }} */ (node);
    found.push(
      literal?.type === "Literal" && typeof literal.value === "string"
        ? literal.value
        : "<computed>",
    );
  };

  new Visitor({
    ImportDeclaration: (node) => add(node.source),
    ExportAllDeclaration: (node) => add(node.source),
    ExportNamedDeclaration: (node) => {
      if (node.source) add(node.source);
    },
    ImportExpression: (node) => add(node.source),
    TSImportType: (node) => add(node.source),
    TSImportEqualsDeclaration: (node) => {
      if (node.moduleReference.type === "TSExternalModuleReference") {
        add(node.moduleReference.expression);
      }
    },
    CallExpression: (node) => {
      if (node.callee.type === "Identifier" && node.callee.name === "require") {
        add(node.arguments[0]);
      }
    },
  }).visit(result.program);
  return found;
}

/**
 * A repository-relative path with forward slashes, for stable violation text.
 *
 * @param {string} repoRoot
 * @param {string} path
 */
export function repoPath(repoRoot, path) {
  return relative(repoRoot, path).replaceAll("\\", "/");
}
