// How wide a Page is, with the room beside its text that "+" and the grip stand in.

import type { Page } from "@loom/contract";

type Kind = Pick<Page, "wide" | "database">;

/** The widest a Page's column gets: a Database has more to lay out than a text. */
export const pageWidth = ({ wide, database }: Kind): string =>
  wide ? "max-w-none" : database ? "max-w-288" : "max-w-200";

/** The same as a length, where 100% is all there is: for what lies over a Page (`with-side.tsx`). */
export const pageWidest = ({ wide, database }: Kind): string =>
  wide ? "100%" : database ? "72rem" : "50rem";
