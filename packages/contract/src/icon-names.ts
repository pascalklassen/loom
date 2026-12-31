// The icons Loom has to pick from, besides emoji: Google's Material Symbols, rounded and filled,
// by its names. A name is kept with the Page that has the icon. What one looks like is the web
// app's (apps/web/src/pages/drawn-icon.tsx), and the words it is found by are in
// packages/language/src/icons.

import { formerLucideNames, lucideNames, matches } from "./lucide-names.ts";
import { materialNames } from "./material-names.ts";

const words = (listed: string) => listed.trim().split(/\s+/);
const pairs = (listed: string) =>
  new Map(words(listed).map((pair) => pair.split("=") as [from: string, to: string]));

export { drawnTogether } from "./material-names.ts";

export type IconCategory = keyof typeof materialNames;

/** Every icon, in the category it is in and in the order they are shown. */
export const iconCategories = Object.entries(materialNames).map(([category, listed]) => ({
  category: category as IconCategory,
  names: words(listed),
}));

export const iconNames: readonly string[] = iconCategories.flatMap(({ names }) => names);

const known = new Set(iconNames);
const ofLucide = new Set(words(lucideNames));
const formerly = pairs(formerLucideNames);
const matched = pairs(matches);

/**
 * The icon that has this name now, by one it had when it was picked: one of `iconNames`, or of
 * Lucide's that has no match among them. Null where there is none.
 */
export function iconNamed(name: string): string | null {
  if (known.has(name)) return name;
  const its = formerly.get(name) ?? name;
  if (!ofLucide.has(its)) return null;
  const same = its.replaceAll("-", "_");
  return matched.get(its) ?? (known.has(same) ? same : its);
}
