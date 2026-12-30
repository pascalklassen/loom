// Numbers and dates are written as the person chose it, which only packages/language knows
// (docs/adr/0014-numbers-and-dates-are-a-choice-of-their-own.md). This flags what writes one
// with a locale of its own: use `dateFormat`, `numberFormat`, `inFigures` or `agoInWords`,
// or `inLook` for a value of a Database. Formulas have the locales that Excel's TEXT names.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoPath, shippedSourceFiles } from "./module-specifiers.mjs";

const folders = [
  "apps/desktop/src",
  "apps/server/src",
  "apps/web/src",
  "packages/contract/src",
  "packages/databases/src",
  "packages/pages/src",
  "packages/ui/src",
];
const byItself =
  /\bIntl\.(?:DateTime|Number|RelativeTime)Format\(|\.toLocale(?:Date|Time)?String\(/g;

/** @param {{ repoRoot: string }} context */
export default function formats({ repoRoot }) {
  return folders
    .flatMap((folder) => shippedSourceFiles(join(repoRoot, folder)))
    .flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(byItself)].map(
        ([found]) => `${repoPath(repoRoot, file)} writes by itself with ${found}…)`,
      ),
    );
}
