import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { NothingHere } from "../shell/nothing-here.tsx";
import { Shell } from "../shell/shell.tsx";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
  // Inside the shell, where the page would be.
  notFoundComponent: NothingHere,
});
