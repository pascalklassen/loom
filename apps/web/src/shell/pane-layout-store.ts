// Pane sizes, a local UI concern (docs/decisions/frontend-state.md). Kept for
// the life of the page; persisting them is a later choice.

import type { PanelLayout as Layout } from "@loom/ui/components/resizable";
import { create } from "zustand";

interface PaneLayoutState {
  layouts: Record<string, Layout>;
  setLayout: (group: string, layout: Layout) => void;
}

export const usePaneLayoutStore = create<PaneLayoutState>()((set) => ({
  layouts: {},
  setLayout: (group, layout) =>
    set((state) => ({ layouts: { ...state.layouts, [group]: layout } })),
}));
