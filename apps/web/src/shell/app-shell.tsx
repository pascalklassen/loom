// The frame around every place. On a wide screen: the sidebar, the main pane,
// and the beside pane that `?beside=` opens next to it. On a phone (plan step
// 6.7): a top bar with the sidebar behind a menu button, and the main pane
// alone; `?beside=` stays in the URL for a wider screen.

import { Button } from "@loom/ui/components/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@loom/ui/components/resizable";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@loom/ui/components/sheet";
import { Toaster } from "@loom/ui/components/sonner";
import { Link } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { useState, type ReactNode } from "react";
import { CommandPalette } from "../palette/command-palette.tsx";
import type { BesideTarget } from "../search.ts";
import { AppSidebar, NeedsYouCount } from "./app-sidebar.tsx";
import { BesidePane } from "./beside-pane.tsx";
import { usePaneLayoutStore } from "./pane-layout-store.ts";
import { useWideScreen } from "./use-wide-screen.ts";

export function AppShell({ beside, children }: { beside?: BesideTarget; children: ReactNode }) {
  const wide = useWideScreen();
  return (
    <>
      {wide ? (
        <WideShell beside={beside}>{children}</WideShell>
      ) : (
        <PhoneShell>{children}</PhoneShell>
      )}
      <CommandPalette />
      <Toaster />
    </>
  );
}

function WideShell({ beside, children }: { beside?: BesideTarget; children: ReactNode }) {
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
    </div>
  );
}

function PhoneShell({ children }: { children: ReactNode }) {
  const [placesOpen, setPlacesOpen] = useState(false);
  return (
    <div className="flex h-svh flex-col overflow-hidden">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b px-2">
        <Sheet open={placesOpen} onOpenChange={setPlacesOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon-lg" aria-label="Places">
              <Menu />
            </Button>
          </SheetTrigger>
          <SheetContent
            aria-describedby={undefined}
            // Following a link closes the drawer; the place opens behind it.
            onClick={(event) => {
              if ((event.target as Element).closest("a")) setPlacesOpen(false);
            }}
          >
            <SheetTitle>Places</SheetTitle>
            <AppSidebar drawer />
          </SheetContent>
        </Sheet>
        <span className="flex-1 text-row font-semibold">Loom</span>
        <Button variant="ghost" size="lg" asChild>
          <Link to="/needs-you">
            Needs you
            <NeedsYouCount />
          </Link>
        </Button>
      </header>
      <main className="min-h-0 flex-1 overflow-auto">{children}</main>
    </div>
  );
}
