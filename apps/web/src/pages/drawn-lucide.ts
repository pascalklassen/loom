// What the icons of Lucide look like that a Page still has from when Loom had those, and that
// have no match among Loom's own (iconNamed in packages/contract). Loaded once one is shown.

import { icons, type LucideIcon } from "lucide-react";

/** Lucide's `arrow-down-0-1` is `ArrowDown01` in its package. */
const inPackage = (name: string) =>
  name
    .split("-")
    .map((part) => `${part[0]!.toUpperCase()}${part.slice(1)}`)
    .join("");

export const drawingOf = (name: string): LucideIcon | undefined =>
  (icons as Partial<Record<string, LucideIcon>>)[inPackage(name)];
