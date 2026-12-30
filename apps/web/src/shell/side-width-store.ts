// How wide the card beside a page is (`side-place.tsx`), as the person dragged it on
// this device: the same for a chat and a history, beside the code and over a Page.

import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** In pixels: as narrow and as wide as it goes, and what it starts with. */
export const cardWidth = { least: 320, most: 960, first: 400 } as const;

interface SideWidthState {
  /** `null` until the person drags it. */
  width: number | null;
  /** Sets the width, held between the narrowest and the widest; `null` gives the first one back. */
  setWidth: (width: number | null) => void;
}

const stored = z.object({
  width: z.number().min(cardWidth.least).max(cardWidth.most).nullable().catch(null),
});

export const useSideWidth = create<SideWidthState>()(
  persist(
    (set) => ({
      width: null,
      setWidth: (width) =>
        set({
          width:
            width === null
              ? null
              : Math.round(Math.min(cardWidth.most, Math.max(cardWidth.least, width))),
        }),
    }),
    {
      name: "loom.side-place",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ width }) => ({ width }),
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

/**
 * The width as CSS, where 100% is the page and the card together. Something of the page
 * always shows, and beside it the page keeps the larger part until the person says else.
 */
export function useCardWidth(floats: boolean): string {
  const width = useSideWidth((state) => state.width);
  if (width === null && !floats) return `min(${cardWidth.first}px, 42%)`;
  return `min(${width ?? cardWidth.first}px, 70%)`;
}
