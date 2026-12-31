// What Loom's own icons look like: all of Lucide's. They are many, so they are loaded once
// one of them is shown (icons-loaded.ts).

import { icons, type LucideIcon } from "lucide-react";

/** Lucide's `arrow-down-0-1` is `ArrowDown01` in its package. */
const inPackage = (name: string) =>
  name
    .split("-")
    .map((part) => `${part[0]!.toUpperCase()}${part.slice(1)}`)
    .join("");

/** By one of the contract's `iconNames`. */
export const drawingOf = (name: string): LucideIcon | undefined =>
  (icons as Partial<Record<string, LucideIcon>>)[inPackage(name)];
