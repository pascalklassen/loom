// The app's one QueryClient. It calls the server whatever the browser says of the
// network: Loom's server is often on this very computer, and a call that then does
// fail says so, where TanStack Query would hold it back without a word.

import { QueryClient } from "@tanstack/react-query";

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // Such a query isn't read again once the network is back, unless told to.
      queries: { networkMode: "always", refetchOnReconnect: true },
      mutations: { networkMode: "always" },
    },
  });
}
