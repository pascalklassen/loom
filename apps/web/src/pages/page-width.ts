// How wide a Page is, with the room beside its text that "+" and the grip stand in.

import type { Page } from "@loom/contract";

/** The widest a Page's column gets: a Database has more to lay out than a text. */
export const pageWidth = ({ wide, database }: Pick<Page, "wide" | "database">): string =>
  wide ? "max-w-none" : database ? "max-w-288" : "max-w-200";
