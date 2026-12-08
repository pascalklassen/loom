import { defineFixture } from "@loom/ui/lib/fixture";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { createAppRouter } from "../router.ts";
import { usePaletteStore } from "../palette/palette-store.ts";
import { defaultSettings } from "@loom/contract";
import { projectsQuery } from "../projects/projects-query.ts";
import { settingsQuery } from "../settings/settings-query.ts";
import { orpc } from "../rpc/client.ts";
import { sampleSessions, sampleTranscripts } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { TranscriptStoreContext } from "../chats/transcript-store.ts";
import { tasksQuery } from "../tasks/tasks-query.ts";

/** The whole app at `url`, with no server: health is seeded and never fetched. */
function shellAt(url: string, width: number, options: { paletteOpen?: boolean } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  queryClient.setQueryData(orpc.system.health.queryKey(), {
    status: "ok",
    contractVersion: 0,
    uptimeMs: 0,
  });
  queryClient.setQueryData(settingsQuery.queryKey, defaultSettings);
  queryClient.setQueryData(projectsQuery.queryKey, [
    {
      id: "loom",
      name: "loom-reimagined",
      path: "D:\\loom-reimagined",
      baseBranch: "main",
      addedAt: 0,
      setupCommand: null,
      checkCommand: null,
    },
    {
      id: "docs",
      name: "loom-docs",
      path: "D:\\loom-docs",
      baseBranch: "main",
      addedAt: 1,
      setupCommand: null,
      checkCommand: null,
    },
  ]);
  queryClient.setQueryData(sessionsQuery.queryKey, sampleSessions);
  queryClient.setQueryData(tasksQuery.queryKey, []);
  const transcripts = sampleTranscripts();
  const router = createAppRouter({
    queryClient,
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  return defineFixture({
    width,
    bleed: true,
    setup: async () => {
      await router.load();
      usePaletteStore.getState().setOpen(options.paletteOpen ?? false);
    },
    render: () => (
      <QueryClientProvider client={queryClient}>
        <TranscriptStoreContext value={transcripts}>
          <RouterProvider router={router} />
        </TranscriptStoreContext>
      </QueryClientProvider>
    ),
  });
}

export const projects = shellAt("/projects", 1000);
const beside = `beside=chat:${sampleSessions[1]!.id}`;
export const projectWithBeside = shellAt(`/projects/loom?${beside}`, 1200);
export const paletteOpen = shellAt(`/projects/loom?${beside}`, 1200, { paletteOpen: true });
export const chat = shellAt(`/projects/loom/chats/${sampleSessions[0]!.id}`, 1200);
export const settings = shellAt("/settings", 1000);
// A phone's width (plan step 6.7): the top bar, and the sidebar in a drawer.
export const needsYouOnAPhone = shellAt("/needs-you", 360);
export const chatOnAPhone = shellAt(`/projects/loom/chats/${sampleSessions[0]!.id}`, 360);
