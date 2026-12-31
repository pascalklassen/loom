// What the panel for icons opens with: whether emoji or Loom's own icons, and the colour
// these had last. Kept on this device.

import { optionColour, type OptionColour } from "@loom/contract";
import { z } from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

const stored = z.object({
  shows: z.enum(["emoji", "icons"]),
  colour: optionColour.nullable(),
});
export type IconKind = z.infer<typeof stored>["shows"];

interface IconPanelState {
  shows: IconKind;
  colour: OptionColour | null;
}

export const useIconPanel = create<IconPanelState>()(
  persist((): IconPanelState => ({ shows: "emoji", colour: null }), {
    name: "loom.icon-panel",
    storage: createJSONStorage(() => localStorage),
    merge: (persisted, current) => {
      const parsed = stored.safeParse(persisted);
      return parsed.success ? parsed.data : current;
    },
  }),
);
