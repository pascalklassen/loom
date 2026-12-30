// Which sections of a Page are open, on this device: reading one is no change to the
// Page, so its text doesn't say. A section is known again by its title.

import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** So many Pages at most; the one that was changed the longest ago goes first. */
const keptPages = 200;

interface OpenSections {
  /** By the id of their Page, each by its title and which one with that title it is. */
  pages: Readonly<Record<string, readonly string[]>>;
  keep: (pageId: string, open: readonly string[]) => void;
}

const stored = z.object({ pages: z.record(z.string(), z.array(z.string())).catch({}) });

export const useOpenSections = create<OpenSections>()(
  persist(
    (set) => ({
      pages: {},
      keep: (pageId, open) =>
        set(({ pages: { [pageId]: _before, ...others } }) => ({
          pages: Object.fromEntries(
            [
              ...Object.entries(others),
              ...(open.length > 0 ? [[pageId, open] as const] : []),
            ].slice(-keptPages),
          ),
        })),
    }),
    {
      name: "loom.open-sections",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ pages }) => ({ pages }),
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);
