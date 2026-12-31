// The icons Loom has to pick from, besides emoji: all of Lucide's, by its names. A name is kept
// with the Page that has the icon, so one that Lucide renames is still known by the old one.
// What one looks like is the web app's (apps/web/src/pages/drawn-icons.ts), and the words it
// is found by are in packages/language/src/icons.

import { formerNames, names } from "./lucide-names.ts";

const words = (listed: string) => listed.trim().split(/\s+/);

export const iconNames: readonly string[] = words(names);

const known = new Set(iconNames);
const formerly = new Map(
  words(formerNames).map((pair) => pair.split("=") as [former: string, now: string]),
);

/** The name an icon goes by now, by any it has had; null where there is none. */
export const iconNamed = (name: string): string | null =>
  known.has(name) ? name : (formerly.get(name) ?? null);
