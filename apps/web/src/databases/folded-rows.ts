// Which rows of a table or a list are folded, so that their sub-items don't show: of each
// View on this device, and still so after a reload.

import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** Ids of rows that are gone stay in it, so a View keeps the newest ones alone. */
const mostOfView = 500;

interface FoldedRows {
  /** By the View's id. */
  folded: Readonly<Record<string, readonly string[]>>;
  fold: (viewId: string, rowId: string, isFolded: boolean) => void;
}

const stored = z.object({ folded: z.record(z.string(), z.array(z.string())).catch({}) });

export const useFoldedRows = create<FoldedRows>()(
  persist(
    (set) => ({
      folded: {},
      fold: (viewId, rowId, isFolded) =>
        set(({ folded: { [viewId]: were = [], ...others } }) => {
          const now = were.filter((each) => each !== rowId);
          if (isFolded) now.push(rowId);
          return {
            folded: now.length > 0 ? { ...others, [viewId]: now.slice(-mostOfView) } : others,
          };
        }),
    }),
    {
      name: "loom.folded-rows",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ folded }) => ({ folded }),
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);
