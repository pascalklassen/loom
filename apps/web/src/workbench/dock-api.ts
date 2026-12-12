// The wide workbench's dockview, for what acts on the layout from outside it:
// keyboard actions and the palette (docs/decisions/frontend-state.md, "Local
// UI"). Null while no wide workbench is on screen, on a phone say.

import type { DockviewApi } from "dockview-react";
import { create } from "zustand";

interface DockApiState {
  api: DockviewApi | null;
  setApi(api: DockviewApi | null): void;
}

export const useDockApi = create<DockApiState>()((set) => ({
  api: null,
  setApi: (api) => set({ api }),
}));
