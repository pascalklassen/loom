import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { CrashedLoom } from "../crash/crashed.tsx";
import { NothingHere } from "../shell/nothing-here.tsx";
import { Shell } from "../shell/shell.tsx";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
  // The shell itself, or what is around every page.
  errorComponent: CrashedLoom,
  // Inside the shell, where the page would be.
  notFoundComponent: NothingHere,
});
