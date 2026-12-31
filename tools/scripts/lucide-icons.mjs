// Writes down which icons a Page can have: all of the installed Lucide's, by its names, with
// its categories and the English words it finds them by (docs/adr/0026-an-icon-is-one-text.md).
// Run it after an update of lucide-react, then give a German word to those of a new name that
// have none (packages/language/src/icons/german.ts), which a test there names:
//
//   node tools/scripts/lucide-icons.mjs

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dirname, "../..");
const lucide = join(root, "apps/web/node_modules/lucide-react");
const { version } = JSON.parse(readFileSync(join(lucide, "package.json"), "utf8"));
const files = {
  names: join(root, "packages/contract/src/lucide-names.ts"),
  categories: join(root, "apps/web/src/pages/lucide-categories.ts"),
  words: join(root, "packages/language/src/icons/lucide-words.ts"),
};

/** What Loom called a few before it had all of them: Pages hold these names. */
const byLoom = {
  "circle-question": "circle-question-mark",
  fingerprint: "fingerprint-pattern",
  "palm-tree": "tree-palm",
  "pine-tree": "tree-pine",
  record: "disc-3",
  train: "train-front",
  tram: "tram-front",
  tree: "tree-deciduous",
  tulip: "flower-2",
};

/** Lucide keeps a renamed icon's old name, as a file that only leads to the new one. */
function installed() {
  const names = [];
  const formerly = new Map(Object.entries(byLoom));
  for (const file of readdirSync(join(lucide, "dist/esm/icons"))) {
    if (!file.endsWith(".mjs") || file === "index.mjs") continue;
    const text = readFileSync(join(lucide, "dist/esm/icons", file), "utf8");
    const name = file.slice(0, -".mjs".length);
    const [, now] = /from ["']\.\/([a-z\d-]+)\.mjs["']/.exec(text) ?? [];
    if (now === undefined) names.push(name);
    else formerly.set(name, now);
  }
  return { names: names.toSorted(), formerly };
}

async function fromLucide(/** @type {string} */ what) {
  const answer = await fetch(`https://lucide.dev/api/${what}`);
  if (!answer.ok) throw new Error(`lucide.dev said ${answer.status} for its ${what}`);
  return /** @type {Record<string, string[]>} */ (await answer.json());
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

const written = (/** @type {string} */ what) =>
  `// ${what} Written by tools/scripts/lucide-icons.mjs from Lucide ${version}.\n`;

const { names, formerly } = installed();
const known = new Set(names);
for (const name of formerly.keys()) if (known.has(name)) formerly.delete(name);

// Pages hold the names there have been.
const before = existsSync(files.names)
  ? await import(pathToFileURL(files.names).href)
  : { names: "", formerNames: "" };
const gone = `${before.names} ${before.formerNames}`
  .split(/\s+/)
  .map((entry) => entry.replace(/=.*/, ""))
  .filter((name) => name !== "" && !known.has(name) && !formerly.has(name));
if (gone.length > 0) throw new Error(`Lucide has none by these names any more: ${gone}`);

const [categories, tags] = await Promise.all([fromLucide("categories"), fromLucide("tags")]);

/** @type {Map<string, string[]>} */
const inCategory = new Map();
for (const name of names) {
  for (const category of categories[name] ?? []) {
    inCategory.set(category, [...(inCategory.get(category) ?? []), name]);
  }
}
const without = names.filter((name) => !categories[name]?.length);
if (without.length > 0) throw new Error(`Lucide has these in no category: ${without}`);

writeFileSync(
  files.names,
  `${written("The icons a Page can have.")}
/** By name, in the order of the alphabet. */
export const names = \`
${inLines(names)}
\`;

/** A name one had before, and the one it has now. */
export const formerNames = \`
${inLines([...formerly].map((pair) => pair.join("=")).toSorted())}
\`;
`,
);
writeFileSync(
  files.categories,
  `${written("Lucide's categories, and the icons in each.")}
export const lucideCategories = {
${[...inCategory]
  .toSorted(([one], [other]) => (one < other ? -1 : 1))
  .map(
    ([category, its]) => `  ${/-/.test(category) ? `"${category}"` : category}: \`
${inLines(its)}
\`,`,
  )
  .join("\n")}
} as const;
`,
);
writeFileSync(
  files.words,
  `${written("The English words Lucide finds its icons by, beside their names.")}
export const lucideWords = \`
${names
  .map((name) => {
    const own = new Set(name.split("-"));
    const words = new Set(
      (tags[name] ?? []).map((word) => word.toLowerCase().replaceAll(",", " ").trim()),
    );
    return `${name}=${[...words].filter((word) => !own.has(word)).join(",")}`;
  })
  .join("\n")}
\`;
`,
);
console.log(
  `${names.length} icons in ${inCategory.size} categories, ${formerly.size} former names`,
);
