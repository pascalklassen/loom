import { defineFixture } from "@loom/ui/lib/fixture";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { createAppRouter } from "../router.ts";
import { orpc } from "../rpc/client.ts";

/** The whole app at `url`, with no server: health is seeded and never fetched. */
function shellAt(url: string, width: number) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  queryClient.setQueryData(orpc.system.health.queryKey(), {
    status: "ok",
    contractVersion: 0,
    uptimeMs: 0,
  });
  const router = createAppRouter({
    queryClient,
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  return defineFixture({
    width,
    bleed: true,
    setup: () => router.load(),
    render: () => (
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    ),
  });
}

export const projects = shellAt("/projects", 1000);
export const projectWithBeside = shellAt("/projects/loom?beside=chat:c1", 1200);
