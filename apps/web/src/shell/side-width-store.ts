// How wide the card beside a page is (`side-place.tsx`), as the person dragged it on
// this device: the same for a chat and a history, beside the code and over a Page. A row
// beside its list has a width of its own, as it holds a whole page.

import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** What stands beside a page. */
export type Beside = "chat" | "history" | "row";

/** In pixels: as narrow and as wide as it goes, and what it starts with. */
const chatWidth = { least: 320, most: 960, first: 400 } as const;
const rowWidth = { least: 360, most: 1200, first: 560 } as const;
export const cardWidth = { chat: chatWidth, history: chatWidth, row: rowWidth } as const;

interface SideWidthState {
  /** `null` until the person drags it. */
  width: number | null;
  /** The same for a row. */
  row: number | null;
  /** Sets the width, held between the narrowest and the widest; `null` gives the first one back. */
  setWidth: (of: Beside, width: number | null) => void;
}

const stored = z.object({
  width: z.number().min(chatWidth.least).max(chatWidth.most).nullable().catch(null),
  row: z.number().min(rowWidth.least).max(rowWidth.most).nullable().catch(null),
});

export const useSideWidth = create<SideWidthState>()(
  persist(
    (set) => ({
      width: null,
      row: null,
      setWidth: (of, width) => {
        const { least, most } = cardWidth[of];
        const held = width === null ? null : Math.round(Math.min(most, Math.max(least, width)));
        set(of === "row" ? { row: held } : { width: held });
      },
    }),
    {
      name: "loom.side-place",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ width, row }) => ({ width, row }),
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

/** As the person dragged it, if they did. */
export const useDraggedWidth = (of: Beside): number | null =>
  useSideWidth((state) => (of === "row" ? state.row : state.width));

/**
 * The width as CSS, where 100% is the page and the card together. Something of the page
 * always shows, and beside it the page keeps the larger part until the person says else.
 */
export function useCardWidth(of: Beside, floats: boolean): string {
  const width = useDraggedWidth(of);
  const { first } = cardWidth[of];
  if (width === null && !floats) return `min(${first}px, 42%)`;
  // Enough of the list to go through it.
  if (width === null && of === "row") return `min(${first}px, 60%)`;
  return `min(${width ?? first}px, 70%)`;
}
