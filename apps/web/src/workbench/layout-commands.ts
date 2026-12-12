// The layout menu's and the area toggles' commands, for the palette and the
// keyboard (docs/decisions/frontend-state.md, "Local UI"): the wide workbench
// puts its own here while it shows, and the Save the layout dialog opens from
// here. Null while no wide workbench is on screen.

import type { WorkbenchLayout } from "@loom/contract";
import { create } from "zustand";
import type { Area } from "./panel-kinds.ts";

export type ToggledArea = Exclude<Area, "main">;

export interface LayoutCommands {
  /** Restores a layout on the place shown; null restores the default layout. */
  restore(layout: WorkbenchLayout | null): void;
  /** Hides an area that shows, or shows it again, as its toggle in the top bar does. */
  toggleArea(area: ToggledArea): void;
}

interface LayoutCommandsState {
  commands: LayoutCommands | null;
  setCommands(commands: LayoutCommands | null): void;
  /** Whether the Save the layout dialog shows. */
  saving: boolean;
  setSaving(saving: boolean): void;
}

export const useLayoutCommands = create<LayoutCommandsState>()((set) => ({
  commands: null,
  setCommands: (commands) => set({ commands }),
  saving: false,
  setSaving: (saving) => set({ saving }),
}));
