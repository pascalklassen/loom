import type { QueryClient } from "@tanstack/react-query";
import { Toaster } from "@loom/ui/components/sonner";
import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";
import { CommandPalette } from "../palette/command-palette.tsx";
import { PageFrame } from "../workbench/page-frame.tsx";
import { PlaceholderPage } from "../workbench/placeholder-page.tsx";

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
    </>
  );
}

function NotFound() {
  return (
    <PageFrame>
      <PlaceholderPage title="Nothing here" note="This address doesn't name a place in Loom.">
        <Link to="/" className="text-row text-link underline-offset-4 hover:underline">
          Go to the workbench
        </Link>
      </PlaceholderPage>
    </PageFrame>
  );
}
