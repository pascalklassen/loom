// The frame around every place: the sidebar, the main pane, and the beside
// pane that `?beside=` opens next to it.

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@loom/ui/components/resizable";
import { Toaster } from "@loom/ui/components/sonner";
import type { ReactNode } from "react";
import { CommandPalette } from "../palette/command-palette.tsx";
import type { BesideTarget } from "../search.ts";
import { AppSidebar } from "./app-sidebar.tsx";
import { BesidePane } from "./beside-pane.tsx";
import { usePaneLayoutStore } from "./pane-layout-store.ts";

export function AppShell({ beside, children }: { beside?: BesideTarget; children: ReactNode }) {
  // One remembered layout per pane arrangement, so opening the beside pane
  // doesn't reuse a one-pane layout.
  const group = beside ? "main+beside" : "main";
  const layout = usePaneLayoutStore((state) => state.layouts[group]);
  const setLayout = usePaneLayoutStore((state) => state.setLayout);

  return (
    <div className="flex h-svh overflow-hidden">
      <AppSidebar />
      <ResizablePanelGroup
        key={group}
        orientation="horizontal"
        defaultLayout={layout}
        onLayoutChanged={(next) => setLayout(group, next)}
      >
        <ResizablePanel id="main" minSize="320px">
          <main className="h-full overflow-auto">{children}</main>
        </ResizablePanel>
        {beside && (
          <>
            <ResizableHandle />
            <ResizablePanel id="beside" defaultSize="40" minSize="280px">
              <BesidePane target={beside} />
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
      <CommandPalette />
      <Toaster />
    </div>
  );
}
