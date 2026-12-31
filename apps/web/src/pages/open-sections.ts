// Which sections of a Page are open and which of its tabs show, on this device: reading one is
// no change to the Page, so its text doesn't say. A section and a tab are known again by their
// titles.

import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** So many Pages at most; the one that was changed the longest ago goes first. */
const keptPages = 200;

interface LeftOpen {
  /** By the id of their Page, each by its title and which one with that title it is. */
  pages: Readonly<Record<string, readonly string[]>>;
  keep: (pageId: string, open: readonly string[]) => void;
}

/** Each of these with its title and which one with that title it is, as it is kept. */
export function named<Each extends { title: string }>(
  all: readonly Each[],
): (Each & { name: string })[] {
  const times = new Map<string, number>();
  return all.map((each) => {
    const title = each.title.trim();
    const count = times.get(title) ?? 0;
    times.set(title, count + 1);
    return { ...each, name: `${count} ${title}` };
  });
}

const stored = z.object({ pages: z.record(z.string(), z.array(z.string())).catch({}) });

const keptAs = (name: string) =>
  create<LeftOpen>()(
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
        name,
        storage: createJSONStorage(() => localStorage),
        partialize: ({ pages }) => ({ pages }),
        merge: (persisted, current) => {
          const parsed = stored.safeParse(persisted);
          return parsed.success ? { ...current, ...parsed.data } : current;
        },
      },
    ),
  );

export const useOpenSections = keptAs("loom.open-sections");
export const useShownTabs = keptAs("loom.shown-tabs");
