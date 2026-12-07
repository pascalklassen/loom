import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  Link,
  Outlet,
  retainSearchParams,
} from "@tanstack/react-router";
import { shellSearch } from "../search.ts";
import { AppShell } from "../shell/app-shell.tsx";
import { PlaceholderPage } from "../shell/placeholder-page.tsx";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  validateSearch: shellSearch,
  // The beside pane stays open across navigations until it is closed.
  search: { middlewares: [retainSearchParams(["beside"])] },
  component: Root,
  notFoundComponent: NotFound,
});

function Root() {
  const { beside } = Route.useSearch();
  return (
    <AppShell beside={beside}>
      <Outlet />
    </AppShell>
  );
}

function NotFound() {
  return (
    <PlaceholderPage title="Nothing here" note="This address doesn't name a place in Loom.">
      <Link to="/projects" className="text-sm text-primary underline-offset-4 hover:underline">
        Go to Projects
      </Link>
    </PlaceholderPage>
  );
}
