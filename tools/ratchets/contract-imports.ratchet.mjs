// packages/contract is bundled into the web app, so its shipped code may import
// only zod, @orpc/* and its own files. Its package.json may depend only on those.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { moduleSpecifiers, repoPath, shippedSourceFiles } from "./module-specifiers.mjs";

/** @param {string} specifier */
const isAllowed = (specifier) =>
  specifier.startsWith("./") ||
  specifier.startsWith("../") ||
  specifier === "zod" ||
  specifier.startsWith("zod/") ||
  specifier.startsWith("@orpc/");

/** @param {{ repoRoot: string }} context */
export default function contractImports({ repoRoot }) {
  const contractDir = join(repoRoot, "packages", "contract");

  const importViolations = shippedSourceFiles(join(contractDir, "src")).flatMap((file) =>
    moduleSpecifiers(file)
      .filter((specifier) => !isAllowed(specifier))
      .map((specifier) => `${repoPath(repoRoot, file)} imports "${specifier}"`),
  );

  const manifestPath = join(contractDir, "package.json");
  /** @type {Record<string, Record<string, string> | undefined>} */
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const dependencyViolations = ["dependencies", "peerDependencies", "optionalDependencies"]
    .flatMap((field) => Object.keys(manifest[field] ?? {}))
    .filter((dependency) => !isAllowed(dependency))
    .map((dependency) => `${repoPath(repoRoot, manifestPath)} depends on "${dependency}"`);

  return [...importViolations, ...dependencyViolations];
}
