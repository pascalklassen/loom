// The app's router. Stories render routes through Storybook's own router instead.

import type { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen.ts";

export function createAppRouter(options: { queryClient: QueryClient }) {
  return createRouter({ routeTree, context: { queryClient: options.queryClient } });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
