// How wide a Page is, with the room beside its text that "+" and the grip stand in.

import type { Page } from "@loom/contract";

type Kind = Pick<Page, "wide" | "database" | "block">;

/** The widest a Page's column gets: a Database and a Custom block have more to lay out than a text. */
export const pageWidth = ({ wide, database, block }: Kind): string =>
  wide ? "max-w-none" : database || block ? "max-w-288" : "max-w-200";

/** The same as a length, for what keeps a Page as wide as it is (`stays-put.tsx`). */
export const pageWidest = ({ wide, database, block }: Kind): string =>
  wide ? "100vw" : database || block ? "72rem" : "50rem";
