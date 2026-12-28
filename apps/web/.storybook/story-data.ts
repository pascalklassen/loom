// The query cache every story starts with: what the server would have answered,
// seeded so nothing is fetched.

import {
  defaultSettings,
  pagesIn,
  positionOnTop,
  type BackupStatus,
  type CheckoutRef,
  type DoctorCheck,
  type DoctorReport,
  type KeptBackup,
  type Page,
  type PagePlace,
  type Settings,
  type SettingsPatch,
} from "@loom/contract";
import {
  hashKey,
  MutationCache,
  QueryClient,
  type MutationOptions,
  type MutationState,
  type QueryKey,
} from "@tanstack/react-query";
import { backupsQuery } from "../src/backups/backups-query.ts";
import { sampleSessions } from "../src/chats/chat-samples.ts";
import { sessionsQuery } from "../src/chats/sessions-query.ts";
import { seedCheckoutFiles } from "../src/files/file-samples.ts";
import { samplePage } from "../src/pages/page-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";
import { projectsQuery } from "../src/projects/projects-query.ts";
import { orpc } from "../src/rpc/client.ts";
import { saveSettingsKey } from "../src/settings/save-settings.ts";
import { settingsQuery } from "../src/settings/settings-query.ts";
import { layoutQueryKey } from "../src/workbench/layout-query.ts";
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

/** A machine where everything Loom needs is there. */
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

/** Backups as they should be: made and copied this morning. */
export const sampleBackups: BackupStatus = {
  doing: null,
  madeAt: Date.now() - 3 * 60 * 60_000,
  failure: null,
  secondCopy: {
    folder: "E:\\Loom backups",
    copiedAt: Date.now() - 3 * 60 * 60_000,
    problem: null,
    lateDays: null,
  },
  trouble: null,
  restoredAt: null,
  restored: null,
  restoreFailure: null,
};

const backupOf = (month: number, day: number, megabytes: number): KeptBackup => {
  const at = new Date(2026, month - 1, day, 8, 15);
  return {
    name: `loom-${at.toISOString().slice(0, 19).replaceAll(":", "-")}Z.db`,
    madeAt: at.getTime(),
    size: Math.round(megabytes * 1024 * 1024),
    places: ["beside", "second-copy"],
  };
};
/** Loom's backups by the stories' day, 15 December 2026: in both places but for two. */
export const sampleKeptBackups: KeptBackup[] = [
  { ...backupOf(12, 15, 18.2), places: ["beside"] },
  backupOf(12, 14, 18.1),
  backupOf(12, 13, 18.1),
  backupOf(12, 11, 17.9),
  backupOf(12, 10, 17.8),
  backupOf(12, 9, 17.8),
  backupOf(12, 8, 17.6),
  backupOf(12, 6, 17.4),
  backupOf(11, 29, 16.8),
  { ...backupOf(10, 25, 14), places: ["second-copy"] },
];

/** The same machine, with these checks failing instead. */
export function doctorReportWith(...failures: DoctorCheck[]): DoctorReport {
  return {
    ...sampleDoctorReport,
    checks: sampleDoctorReport.checks.map(
      (each) => failures.find(({ id }) => id === each.id) ?? each,
    ),
  };
}

function check(
  id: DoctorCheck["id"],
  title: string,
  status: DoctorCheck["status"],
  detail: string,
): DoctorCheck {
  return { id, title, status, detail, fix: null, action: null };
}

/**
 * Stories have no server. A story answers a call itself by giving its
 * mutation key a `mutationFn` with `setMutationDefaults`. The workbench saves a
 * checkout's layout after the person changes it (a story's drag, say), and settings when the person
 * changes one, and a Page is made, moved or given an icon; without a server those failed. Here they are answered as
 * the server answers them. Every other call still fails as it would without one.
 */
class StoryMutationCache extends MutationCache {
  override build<TData, TError, TVariables, TOnMutateResult>(
    client: QueryClient,
    options: MutationOptions<TData, TError, TVariables, TOnMutateResult>,
    state?: MutationState<TData, TError, TVariables, TOnMutateResult>,
  ) {
    const key = options.mutationKey === undefined ? undefined : hashKey(options.mutationKey);
    // A story answers a call itself (a refusal, say) by setting the mutation's defaults.
    const story =
      options.mutationKey === undefined
        ? undefined
        : client.getMutationDefaults(options.mutationKey).mutationFn;
    if (story) {
      return super.build(client, { ...options, mutationFn: story } as typeof options, state);
    }
    const savesLayout = key === hashKey(orpc.layout.save.mutationKey());
    // A setting saved (the tree's order, say) is kept, as the server keeps it.
    const savesSettings = key === hashKey(saveSettingsKey);
    // What a Page's move or its icon changes shows before it is answered.
    const changesPage =
      key === hashKey(orpc.page.move.mutationKey()) ||
      key === hashKey(orpc.page.setIcon.mutationKey());
    const makesPage = key === hashKey(orpc.page.create.mutationKey());
    const answered: typeof options = makesPage
      ? {
          ...options,
          mutationFn: async (input) => {
            const { title = "", ...place } = input as PagePlace & { title?: string };
            const pages = client.getQueryData<Page[]>(pagesQuery.queryKey) ?? [];
            const position = positionOnTop(pagesIn(pages, place));
            return samplePage(crypto.randomUUID(), title, 0, { ...place, position }) as TData;
          },
        }
      : changesPage
        ? { ...options, mutationFn: async () => undefined as TData }
        : savesLayout
          ? {
              ...options,
              mutationFn: async (input) =>
                ({ checkout: (input as { checkout: CheckoutRef }).checkout }) as TData,
            }
          : savesSettings
            ? {
                ...options,
                mutationFn: async (patch) =>
                  client.setQueryData<Settings>(settingsQuery.queryKey, (settings) =>
                    settings ? { ...settings, ...(patch as SettingsPatch) } : settings,
                  ) as TData,
              }
            : options;
    return super.build(client, answered, state);
  }
}

export function storyQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    mutationCache: new StoryMutationCache(),
  });
  queryClient.setQueryData(settingsQuery.queryKey, defaultSettings);
  queryClient.setQueryData(projectsQuery.queryKey, sampleProjects);
  queryClient.setQueryData(sessionsQuery.queryKey, sampleSessions);
  queryClient.setQueryData(workspacesQuery.queryKey, []);
  queryClient.setQueryData(pagesQuery.queryKey, []);
  queryClient.setQueryData(backupsQuery.queryKey, sampleBackups);
  queryClient.setQueryData(orpc.backup.list.queryKey(), {
    backups: sampleKeptBackups,
    problem: null,
  });
  queryClient.setQueryData(orpc.doctor.run.queryKey(), sampleDoctorReport);
  // Each Project's main checkout, for Code's files and tabs.
  for (const project of sampleProjects) {
    seedCheckoutFiles(queryClient, { projectId: project.id });
    queryClient.setQueryData(layoutQueryKey({ projectId: project.id }), null);
  }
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
