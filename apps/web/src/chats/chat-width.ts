// Whether a chat that has the page to itself takes all the room beside the sidebar, or
// one column of 43rem: one choice for every chat, kept on this device, as it goes with
// the size of its window.

import { t } from "@loom/language";
import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";

interface ChatWidthState {
  full: boolean;
  setFull: (full: boolean) => void;
}

const stored = z.object({ full: z.boolean() });

export const useChatWidth = create<ChatWidthState>()(
  persist((set) => ({ full: true, setFull: (full) => set({ full }) }), {
    name: "loom.chat-width",
    storage: createJSONStorage(() => localStorage),
    partialize: ({ full }) => ({ full }),
    merge: (persisted, current) => {
      const parsed = stored.safeParse(persisted);
      return parsed.success ? { ...current, ...parsed.data } : current;
    },
  }),
);

/** The line in a chat's "…" that says which it is; none on a phone, which has no more room to give. */
export function useFullWidthItems(): TreeMenuItem[] {
  const { full, setFull } = useChatWidth();
  const wide = useWideScreen();
  return wide
    ? [{ label: t("pages.menu.fullWidth"), picked: full, run: () => setFull(!full) }]
    : [];
}
