// Code's right sidebar as the person left it, on this device: whether it
// shows, how wide it is, and which section it is on. A phone has no room for it
// and shows the same sections as a list of their own (`phone-workbench.tsx`).

import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/** What it shows, one at a time, in its order. */
export const sideSections = ["files", "changes", "search"] as const;
export type SideSection = (typeof sideSections)[number];

/** Its width in pixels: as narrow and as wide as it goes, and what it starts with. */
export const sideWidth = { least: 208, most: 480, first: 272 } as const;

interface RightSidebarState {
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
  section: SideSection;
  /** Turns to a section, and brings the sidebar back when it is hidden. */
  show: (section: SideSection) => void;
  width: number;
  /** Sets the width, held between the narrowest and the widest. */
  setWidth: (width: number) => void;
}

const stored = z.object({
  hidden: z.boolean().catch(false),
  section: z.enum(sideSections).catch("files"),
  width: z.number().min(sideWidth.least).max(sideWidth.most).catch(sideWidth.first),
});

export const useRightSidebar = create<RightSidebarState>()(
  persist(
    (set) => ({
      hidden: false,
      setHidden: (hidden) => set({ hidden }),
      section: "files",
      show: (section) => set({ section, hidden: false }),
      width: sideWidth.first,
      setWidth: (width) =>
        set({ width: Math.round(Math.min(sideWidth.most, Math.max(sideWidth.least, width))) }),
    }),
    {
      name: "loom.right-sidebar",
      storage: createJSONStorage(() => localStorage),
      partialize: ({ hidden, section, width }) => ({ hidden, section, width }),
      merge: (persisted, current) => {
        const parsed = stored.safeParse(persisted);
        return parsed.success ? { ...current, ...parsed.data } : current;
      },
    },
  ),
);

/** Puts the keyboard on the button that shows the sidebar again. */
export function focusItsButton(): void {
  requestAnimationFrame(() =>
    document.querySelector<HTMLElement>("[data-show-right-sidebar]")?.focus(),
  );
}

/** Puts the keyboard on the section that shows, from where Tab goes on into it. */
export function focusRightSidebar(): void {
  // Once it is on the page.
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLElement>('[data-right-sidebar] [data-section][aria-pressed="true"]')
      ?.focus(),
  );
}
