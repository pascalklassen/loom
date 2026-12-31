// The app's router. Stories render routes through Storybook's own router instead.

import type { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { CrashedPage } from "./crash/crashed.tsx";
import { rememberComponents } from "./crash/crash-report.ts";
import { routeTree } from "./routeTree.gen.ts";

export function createAppRouter(options: { queryClient: QueryClient }) {
  return createRouter({
    routeTree,
    context: { queryClient: options.queryClient },
    // What a link leads to is fetched while the pointer is on its way to the press.
    defaultPreload: "intent",
    // In the crashed page's place: the sidebar and the top bar stay.
    defaultErrorComponent: CrashedPage,
    defaultOnCatch: rememberComponents,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
