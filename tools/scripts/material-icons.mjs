// Writes down the icons a Page can have: Google's Material Symbols, rounded and filled, by
// their names, with their categories, the English words that find them and their drawings
// (docs/adr/0026-an-icon-is-one-text.md). To take a newer version, change the one here, run
//
//   node tools/scripts/material-icons.mjs
//
// and give a German word to the pieces of new names that have none
// (packages/language/src/icons/german.ts), which a test there names.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** Google's drawings as files: a package of the weight and size Loom draws them in. */
const drawings = "@material-symbols/svg-400@0.51.0";
const about = "https://fonts.google.com/metadata/icons?key=material_symbols&incomplete=true";
const family = "Material Symbols Rounded";
/** How many drawings are loaded together: a Page with one icon loads this many. */
const together = 100;

const root = join(import.meta.dirname, "../..");
const files = {
  names: join(root, "packages/contract/src/material-names.ts"),
  words: join(root, "packages/language/src/icons/material-words.ts"),
  drawings: join(root, "apps/web/src/pages/material-icons"),
};

/** In the order the picker shows them, by Google's names for them. */
const categories = {
  Social: "social",
  Activities: "activities",
  Travel: "travel",
  Transit: "transit",
  Maps: "maps",
  Household: "household",
  Business: "business",
  Communicate: "communicate",
  Images: "images",
  "Audio&Video": "media",
  Text: "text",
  Actions: "actions",
  "UI actions": "interface",
  Hardware: "hardware",
  Home: "smartHome",
  Android: "system",
  Privacy: "privacy",
};

/**
 * @typedef {{ name: string, popularity: number, categories: string[], tags: string[],
 *   unsupported_families: string[] }} Symbol
 */

/** @returns {Promise<Symbol[]>} */
async function symbols() {
  const answer = await fetch(about);
  if (!answer.ok) throw new Error(`Google said ${answer.status}`);
  const text = await answer.text();
  // It starts with a line that keeps a browser from running it.
  const { icons } = JSON.parse(text.slice(text.indexOf("{")));
  return icons.filter((/** @type {Symbol} */ icon) => !icon.unsupported_families.includes(family));
}

/** The package's folder of rounded drawings, unpacked in `into`. */
function unpacked(/** @type {string} */ into) {
  const packed = execFileSync("npm", ["pack", drawings, "--silent"], {
    cwd: into,
    encoding: "utf8",
  });
  execFileSync("tar", ["xzf", packed.trim()], { cwd: into });
  return join(into, "package");
}

/** Its words side by side, in lines as long as the formatter's. */
function inLines(/** @type {string[]} */ words) {
  let length = 0;
  return words
    .map((word) => {
      const goesOn = length > 0 && length + word.length < 100;
      const between = length === 0 ? "" : goesOn ? " " : "\n";
      length = (goesOn ? length + 1 : 0) + word.length;
      return between + word;
    })
    .join("");
}

/** The outline in one of the package's files, all of which are a single path. */
function pathIn(/** @type {string} */ file) {
  const [, path] =
    /viewBox="0 -960 960 960"><path d="([^"]+)"\/><\/svg>/.exec(readFileSync(file, "utf8")) ?? [];
  if (!path) throw new Error(`${file} isn't one path`);
  return path;
}

/** The first line of a file that is written here. */
const written = (/** @type {string} */ what) =>
  `// ${what} Written by tools/scripts/material-icons.mjs.\n`;

const folder = mkdtempSync(join(tmpdir(), "material-icons-"));
try {
  const from = unpacked(folder);
  const drawn = join(from, "rounded");
  const inPackage = new Set(readdirSync(drawn));
  const all = (await symbols()).filter(({ name }) => inPackage.has(`${name}-fill.svg`));

  const strange = new Set(
    all.map((icon) => icon.categories[0]).filter((each) => !(each && each in categories)),
  );
  if (strange.size > 0) throw new Error(`Google has new categories: ${[...strange]}`);
  // In each the ones that are used the most come first.
  const inCategory = Object.entries(categories).map(([category, key]) => ({
    key,
    names: all
      .filter((icon) => icon.categories[0] === category)
      .toSorted((one, other) => other.popularity - one.popularity)
      .map(({ name }) => name),
  }));
  const names = inCategory.flatMap((category) => category.names);

  // Pages hold the names there have been.
  if (existsSync(files.names)) {
    const before = await import(pathToFileURL(files.names).href);
    const held = Object.values(before.materialNames).join(" ").split(/\s+/).filter(Boolean);
    const gone = held.filter((name) => !names.includes(name));
    if (gone.length > 0) throw new Error(`These are gone, and Pages may have them: ${gone}`);
  }

  writeFileSync(
    files.names,
    `${written("The icons a Page can have, Google's Material Symbols, in its categories.")}
export const materialNames = {
${inCategory.map(({ key, names: its }) => `  ${key}: \`\n${inLines(its)}\n\`,`).join("\n")}
} as const;

/** How many of them have their drawings in one file. */
export const drawnTogether = ${together};
`,
  );

  // A word that hundreds have, such as "symbol", finds nothing.
  const count = new Map();
  for (const { tags } of all)
    for (const tag of new Set(tags)) count.set(tag, (count.get(tag) ?? 0) + 1);
  const wordsOf = (/** @type {Symbol} */ { name, tags }) => {
    const own = new Set(name.split("_"));
    const words = new Set(
      tags.map((tag) =>
        tag
          .toLowerCase()
          .replaceAll(/[,`\\\s]+/g, " ")
          .trim(),
      ),
    );
    return [...words].filter((word) => word && !own.has(word) && (count.get(word) ?? 0) < 120);
  };
  writeFileSync(
    files.words,
    `${written("The English words Google finds its icons by, beside their names.")}
export const materialWords = \`
${all
  .toSorted((one, other) => (one.name < other.name ? -1 : 1))
  .map((icon) => `${icon.name}=${wordsOf(icon).join(",")}`)
  .join("\n")}
\`;
`,
  );

  rmSync(files.drawings, { recursive: true, force: true });
  mkdirSync(files.drawings);
  for (let at = 0; at < names.length; at += together) {
    const paths = names
      .slice(at, at + together)
      .map((name) => pathIn(join(drawn, `${name}-fill.svg`)));
    writeFileSync(
      join(files.drawings, `${at / together}.json`),
      `${JSON.stringify(paths, null, 2)}\n`,
    );
  }
  // Apache 2.0 asks for it wherever the drawings are.
  copyFileSync(join(from, "LICENSE"), join(files.drawings, "LICENSE"));
  console.log(`${names.length} icons in ${inCategory.length} categories`);
} finally {
  rmSync(folder, { recursive: true, force: true });
}
