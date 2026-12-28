// The sidebar as the person left it, on this device: whether it is hidden, and
// which rows are folded. The drawer a narrow window shows instead starts shut.

import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { isWideScreen } from "./use-wide-screen.ts";

interface SidebarState {
  /** Hidden by the person; a narrow window has the drawer whatever this says. */
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
  /** Rows folded or unfolded by the person, by key; the rest keep their first state. */
  unfolded: Readonly<Record<string, boolean>>;
  setUnfolded: (keys: readonly string[], unfolded: boolean) => void;
  /** Whether the drawer shows, in a narrow window. */
  drawer: boolean;
  setDrawer: (drawer: boolean) => void;
}

const stored = z.object({
  hidden: z.boolean().catch(false),
  unfolded: z.record(z.string(), z.boolean()).catch({}),
});

export const useSidebar = create<SidebarState>()(
  persist(
    (set) => ({
      hidden: false,
      setHidden: (hidden) => set({ hidden }),
      unfolded: {},
      setUnfolded: (keys, unfolded) =>
        set((state) => ({
          unfolded: {
            ...state.unfolded,
            ...Object.fromEntries(keys.map((key) => [key, unfolded])),
          },
        })),
      drawer: false,
      setDrawer: (drawer) => set({ drawer }),
    }),
    {
      name: "loom.sidebar",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ hidden, unfolded }) => ({ hidden, unfolded }),
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

/** Shows the sidebar or puts it away: beside the page, or as the drawer in a narrow window. */
export function toggleSidebar(): void {
  const { hidden, setHidden, drawer, setDrawer } = useSidebar.getState();
  if (isWideScreen()) setHidden(!hidden);
  else setDrawer(!drawer);
}

/** Shows the sidebar, and puts the focus on the tree's row that Tab lands on. */
export function focusSidebar(): void {
  const { setHidden, setDrawer } = useSidebar.getState();
  if (isWideScreen()) setHidden(false);
  else setDrawer(true);
  // Once it is on the page.
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLElement>('[data-tree="Projects"] [data-tree-item][tabindex="0"]')
      ?.focus(),
  );
}
