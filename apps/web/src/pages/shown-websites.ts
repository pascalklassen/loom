// Which websites the person said to show in their Pages, on this device. Until then a Page
// that holds one contacts nobody: whoever wrote the address into it, Claude too, could have
// put words of the Page in it. So it is this address that is shown, and no other of the site.

import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** So many at most; the one that was shown the longest ago is asked for again. */
const kept = 500;

interface ShownWebsites {
  addresses: readonly string[];
  show: (address: string) => void;
  hide: (address: string) => void;
}

const without = (all: readonly string[], address: string) => all.filter((each) => each !== address);

const stored = z.object({ addresses: z.array(z.string()).catch([]) });

export const useShownWebsites = create<ShownWebsites>()(
  persist(
    (set) => ({
      addresses: [],
      show: (address) =>
        set(({ addresses }) => ({
          addresses: [...without(addresses, address), address].slice(-kept),
        })),
      hide: (address) => set(({ addresses }) => ({ addresses: without(addresses, address) })),
    }),
    {
      name: "loom.shown-websites",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ addresses }) => ({ addresses }),
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

export const useIsShown = (address: string | undefined): boolean =>
  useShownWebsites(({ addresses }) => address !== undefined && addresses.includes(address));

/** Whether a website can be shown from there at all: Loom's own pages can't. */
export const isElsewhere = (address: string): boolean =>
  new URL(address).host !== globalThis.location.host;
