// The query cache every story starts with: what the server would have answered,
// seeded so nothing is fetched (the same data as shell/app-shell.fixture.tsx).

import { defaultSettings } from "@loom/contract";
import { QueryClient } from "@tanstack/react-query";
import { sampleSessions } from "../src/chats/chat-samples.ts";
import { sessionsQuery } from "../src/chats/sessions-query.ts";
import { projectsQuery } from "../src/projects/projects-query.ts";
import { orpc } from "../src/rpc/client.ts";
import { settingsQuery } from "../src/settings/settings-query.ts";
import { tasksQuery } from "../src/tasks/tasks-query.ts";

export const sampleProjects = [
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
];

export function storyQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  queryClient.setQueryData(orpc.system.health.queryKey(), {
    status: "ok",
    contractVersion: 0,
    uptimeMs: 0,
  });
  queryClient.setQueryData(settingsQuery.queryKey, defaultSettings);
  queryClient.setQueryData(projectsQuery.queryKey, sampleProjects);
  queryClient.setQueryData(sessionsQuery.queryKey, sampleSessions);
  queryClient.setQueryData(tasksQuery.queryKey, []);
  return queryClient;
}
