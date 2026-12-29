// What the person had open, the newest first, on this device: the cards on Home.

import { useEffect } from "react";
import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { usePages } from "../pages/pages-query.ts";
import { isThing } from "./things.tsx";
import { step, useTrail } from "./trail.ts";

/** More than Home shows, since what is gone since isn't shown. */
const kept = 20;

interface RecentState {
  /** Their steps in the trail (`step` in trail.ts). */
  keys: readonly string[];
  opened: (key: string) => void;
}

const stored = z.object({ keys: z.array(z.string()).catch([]) });

export const useRecent = create<RecentState>()(
  persist(
    (set) => ({
      keys: [],
      opened: (key) =>
        set(({ keys }) => ({ keys: [key, ...keys.filter((each) => each !== key)].slice(0, kept) })),
    }),
    {
      name: "loom.recent",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ keys }) => ({ keys }),
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

/** Keeps each thing whose page shows, but for a Template: it isn't what the person works on. */
export function useRememberThings(): void {
  const at = useTrail().at(-1);
  const pages = usePages();
  const inTemplate = pages?.some(({ id, template }) => template && step.page(id) === at);
  useEffect(() => {
    // Not before it is known whether it is one.
    if (at && inTemplate === false && isThing(at)) useRecent.getState().opened(at);
  }, [at, inTemplate]);
}
