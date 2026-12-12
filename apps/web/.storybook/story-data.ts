// The query cache every story starts with: what the server would have answered,
// seeded so nothing is fetched.

import { defaultSettings, type DoctorCheck, type DoctorReport } from "@loom/contract";
import { QueryClient, type QueryKey } from "@tanstack/react-query";
import { sampleSessions } from "../src/chats/chat-samples.ts";
import { sessionsQuery } from "../src/chats/sessions-query.ts";
import { seedCheckoutFiles } from "../src/files/file-samples.ts";
import { projectsQuery } from "../src/projects/projects-query.ts";
import { orpc } from "../src/rpc/client.ts";
import { settingsQuery } from "../src/settings/settings-query.ts";
import { workspacesQuery } from "../src/workspaces/workspaces-query.ts";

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

/** A machine where everything Loom needs is there: what the first run's checklist shows. */
export const sampleDoctorReport: DoctorReport = {
  ranAt: 0,
  checks: [
    check("claude", "Claude Code", "pass", "claude 2.4.1"),
    check("claude-sign-in", "Claude Code sign-in", "pass", "Signed in"),
    check("gh", "GitHub CLI", "pass", "gh 2.81.0, signed in"),
    check("git", "Git", "pass", "git 2.52.0"),
    check("long-paths", "Long paths", "pass", "Enabled"),
    check("worktree-root", "Worktree root", "pass", "D:\\loom-worktrees is writable"),
    check("defender", "Windows Defender", "pass", "D:\\loom-worktrees isn't scanned"),
    check("remote-access", "Remote access", "skip", "Off"),
  ],
};

function check(
  id: DoctorCheck["id"],
  title: string,
  status: DoctorCheck["status"],
  detail: string,
): DoctorCheck {
  return { id, title, status, detail, fix: null, action: null };
}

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
  queryClient.setQueryData(workspacesQuery.queryKey, []);
  queryClient.setQueryData(orpc.doctor.run.queryKey(), sampleDoctorReport);
  // The layout menu's named layouts: none saved yet.
  queryClient.setQueryData(orpc.layout.listNamed.queryKey(), []);
  // Each Project's main checkout, for the workbench's Files panel and file tabs.
  for (const project of sampleProjects) seedCheckoutFiles(queryClient, { projectId: project.id });
  return queryClient;
}

/**
 * Seeds a query that failed with `message`, as the server's refusal would
 * leave it. It isn't tried again on mount, so the story fetches nothing.
 */
export function seedQueryError(
  queryClient: QueryClient,
  queryKey: QueryKey,
  message: string,
): void {
  queryClient.setQueryDefaults(queryKey, { retryOnMount: false });
  queryClient
    .getQueryCache()
    .build(queryClient, { queryKey })
    .setState({
      status: "error",
      fetchStatus: "idle",
      error: new Error(message),
      errorUpdatedAt: 1,
      fetchFailureCount: 1,
      fetchFailureReason: new Error(message),
    });
}
