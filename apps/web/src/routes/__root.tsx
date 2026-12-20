import type { QueryClient } from "@tanstack/react-query";
import { Toaster } from "@loom/ui/components/sonner";
import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";
import { CommandPalette } from "../palette/command-palette.tsx";
import { TabPage } from "../workbench/tab-page.tsx";
import { WindowTitleBar } from "../workbench/top-bar.tsx";
import { NewWorkspaceReady } from "../workspaces/new-workspace-ready.tsx";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
  notFoundComponent: NotFound,
});

function Root() {
  return (
    <>
      <Outlet />
      <CommandPalette />
      <Toaster />
      <NewWorkspaceReady />
    </>
  );
}

/** An address that names no place: a page of its own, which leads to the workbench. */
function NotFound() {
  return (
    <div className="flex h-svh flex-col">
      <WindowTitleBar />
      <main className="min-h-0 flex-1 overflow-auto bg-background">
        <TabPage title="Nothing here" note="This address doesn't name a place in Loom.">
          <Link to="/" className="text-row text-link underline-offset-4 hover:underline">
            Go to the workbench
          </Link>
        </TabPage>
      </main>
    </div>
  );
}
