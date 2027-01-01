// The query cache every story starts with: what the server would have answered,
// seeded so nothing is fetched.

import {
  defaultSettings,
  type BackupStatus,
  type CheckoutRef,
  type DoctorCheck,
  type DoctorReport,
  type KeptBackup,
  type Option,
  type Page,
  type Property,
  type PropertyType,
  type Restored,
  type Settings,
  type SettingsPatch,
  type StatusPart,
  type TrashEntry,
  type ViewLayout,
} from "@loom/contract";
import {
  freeName,
  freeViewName,
  insteadOf,
  layoutName,
  layoutSet,
  newView,
  positionAtEnd,
  propertiesOf,
  startOf,
  typeName,
  viewPositionAtEnd,
} from "@loom/databases";
import {
  hashKey,
  MutationCache,
  partialMatchKey,
  QueryCache,
  QueryClient,
  type MutationOptions,
  type MutationState,
  type QueryKey,
  type QueryOptions,
  type QueryState,
  type WithRequired,
} from "@tanstack/react-query";
import { backupsQuery } from "../src/backups/backups-query.ts";
import { sampleSessions } from "../src/chats/chat-samples.ts";
import { sessionsQuery } from "../src/chats/sessions-query.ts";
import { databaseQuery } from "../src/databases/database-query.ts";
import { databasesQuery } from "../src/databases/database-query.ts";
import { seedNewDatabase, seedToday } from "../src/databases/database-samples.ts";
import { remindersQuery } from "../src/reminders/reminders-query.ts";
import { dailyNotesQuery } from "../src/daily-notes/daily-notes-query.ts";
import { keepDailyNotesIn, openTodaysNote } from "../src/daily-notes/daily-notes-samples.ts";
import { seedCheckoutFiles } from "../src/files/file-samples.ts";
import { pagesQuery } from "../src/pages/pages-query.ts";
import { projectsQuery } from "../src/projects/projects-query.ts";
import { seedTaskDatabases, writeQuickNote } from "../src/quick-note/quick-note-samples.ts";
import { orpc } from "../src/rpc/client.ts";
import { saveSettingsKey } from "../src/settings/save-settings.ts";
import { ownThemesQuery } from "../src/settings/own-themes.ts";
import { settingsQuery } from "../src/settings/settings-query.ts";
import { openTasksQuery } from "../src/tasks/open-tasks-query.ts";
import { trashQuery } from "../src/trash/trash-query.ts";
import {
  answered,
  changeType,
  countRows,
  giveTypeBack,
  press,
  addOtherSide,
  removeProperty,
  restoreProperty,
  takeBack,
} from "./database-answers.ts";
import { addSprints } from "./sprint-answers.ts";
import {
  createPage,
  discard,
  duplicate,
  namePart,
  partAt,
  fromTable,
  repeatRow,
  saveAsTemplate,
  sendBlocks,
  startFrom,
} from "./template-answers.ts";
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
    instructions: null,
  },
  {
    id: "docs",
    name: "loom-docs",
    path: "D:\\loom-docs",
    baseBranch: "main",
    addedAt: 1,
    setupCommand: null,
    checkCommand: null,
    instructions: null,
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

/** What the server answers a call with, for the calls stories make without answering themselves. */
type Answer = (client: QueryClient, input: unknown) => unknown;

const trashOf = (client: QueryClient) => client.getQueryData(trashQuery.queryKey) ?? [];

/** By the hash of the call's mutation key. */
const answers = new Map<string, Answer>(
  (
    [
      // The workbench saves a checkout's layout after the person changes it, by a drag say.
      [
        orpc.layout.save.mutationKey(),
        (_, input) => ({ checkout: (input as { checkout: CheckoutRef }).checkout }),
      ],
      // A setting saved (the tree's order, say) is kept, as the server keeps it.
      [
        saveSettingsKey,
        (client, patch) =>
          client.setQueryData<Settings>(settingsQuery.queryKey, (settings) =>
            settings ? { ...settings, ...(patch as SettingsPatch) } : settings,
          ),
      ],
      // What this changes shows before it is answered.
      [
        orpc.settings.setFavourite.mutationKey(),
        (client) => client.getQueryData<Settings>(settingsQuery.queryKey),
      ],
      [orpc.page.create.mutationKey(), createPage],
      [orpc.page.discard.mutationKey(), discard],
      [orpc.page.saveAsTemplate.mutationKey(), saveAsTemplate],
      [orpc.page.duplicate.mutationKey(), duplicate],
      [orpc.page.startFrom.mutationKey(), startFrom],
      [orpc.page.sendBlocks.mutationKey(), sendBlocks],
      [orpc.page.namePart.mutationKey(), namePart],
      [orpc.page.part.mutationKey(), partAt],
      [orpc.database.setEveryTemplate.mutationKey(), () => ({ changes: [12] })],
      [orpc.database.setQuickEntry.mutationKey(), () => ({ changes: [13] })],
      [
        orpc.reminder.seen.mutationKey(),
        (client, input) => {
          client.setQueryData(remindersQuery.queryKey, (open = []) =>
            open.filter(({ id }) => id !== (input as { id: string }).id),
          );
          return input;
        },
      ],
      [orpc.database.setRepeat.mutationKey(), () => ({ changes: [31] })],
      [orpc.database.repeatRow.mutationKey(), repeatRow],
      [orpc.dailyNotes.keepIn.mutationKey(), keepDailyNotesIn],
      [orpc.dailyNotes.openToday.mutationKey(), openTodaysNote],
      [orpc.quickNote.write.mutationKey(), writeQuickNote],
      // Databases: what changes in one shows before it is answered, or once it is.
      [
        orpc.database.make.mutationKey(),
        (client, input) => {
          seedNewDatabase(client, (input as { pageId: string }).pageId);
          return { changes: [1] };
        },
      ],
      [orpc.database.fromTable.mutationKey(), fromTable],
      [orpc.database.takeBack.mutationKey(), takeBack],
      [orpc.database.changeType.mutationKey(), changeType],
      [orpc.database.giveTypeBack.mutationKey(), giveTypeBack],
      [orpc.database.removeProperty.mutationKey(), removeProperty],
      [
        orpc.database.addProperty.mutationKey(),
        (client, input) => {
          const { databaseId, name, type, formula, linksTo, single, mirrors } = input as {
            databaseId: string;
            name?: string;
            type: PropertyType;
            formula?: string;
            linksTo?: string;
            single?: boolean;
            mirrors?: string;
          };
          if (mirrors !== undefined) return addOtherSide(client, { databaseId, mirrors });
          const known = client.getQueryData(databaseQuery(databaseId).queryKey)!.setup;
          const property: Property = {
            id: crypto.randomUUID(),
            position: known.properties.length + 10,
            name: name ?? freeName(typeName(type), known),
            type,
            ...startOf(type, () => crypto.randomUUID()),
            ...(formula === undefined ? {} : { formula }),
            ...(linksTo === undefined ? {} : { linksTo }),
            ...(single === undefined ? {} : { single }),
            deleted: false,
          };
          if (type === "id") countRows(client, databaseId, property.id);
          return { changes: [3], property };
        },
      ],
      [
        orpc.database.addOption.mutationKey(),
        (client, input) => {
          const { databaseId, propertyId, name, part } = input as {
            databaseId: string;
            propertyId: string;
            name: string;
            part?: StatusPart;
          };
          const { setup } = client.getQueryData(databaseQuery(databaseId).queryKey)!;
          const property = setup.properties.find(({ id }) => id === propertyId)!;
          const option: Option = {
            id: crypto.randomUUID(),
            position: positionAtEnd(property),
            name,
            ...(part ? { part } : {}),
            deleted: false,
          };
          return { changes: [6], option };
        },
      ],
      [orpc.database.changeOption.mutationKey(), () => ({ changes: [7] })],
      [
        orpc.database.removeOption.mutationKey(),
        (client, input) => {
          const { databaseId, propertyId, optionId } = input as {
            databaseId: string;
            propertyId: string;
            optionId: string;
          };
          const { setup, rows } = client.getQueryData(databaseQuery(databaseId).queryKey)!;
          const property = setup.properties.find(({ id }) => id === propertyId)!;
          const having = rows.filter(({ values }) =>
            [values[propertyId]].flat().includes(optionId),
          );
          return { changes: [8], rows: having.length, to: insteadOf(property, optionId) };
        },
      ],
      [orpc.database.changeProperty.mutationKey(), () => ({ changes: [4] })],
      [orpc.database.setValues.mutationKey(), () => ({ changes: [5] })],
      [orpc.database.giveCells.mutationKey(), () => ({ changes: [18] })],
      [orpc.page.update.mutationKey(), () => ({ changeId: 16 })],
      [orpc.database.press.mutationKey(), press],
      [orpc.database.setDueDate.mutationKey(), () => ({ changes: [12] })],
      [orpc.database.setWaits.mutationKey(), () => ({ changes: [19] })],
      [orpc.database.addSprints.mutationKey(), addSprints],
      [orpc.database.renameTitle.mutationKey(), () => ({ changes: [13] })],
      [
        orpc.database.addView.mutationKey(),
        (client, input) => {
          const { databaseId, layout = "table" } = input as {
            databaseId: string;
            layout?: ViewLayout;
          };
          const { setup } = client.getQueryData(databaseQuery(databaseId).queryKey)!;
          const asked = {
            ...layoutSet(setup, layout),
            name: freeViewName(layoutName(layout), setup),
            shown: propertiesOf(setup).map(({ id }) => id),
          };
          const view = newView(asked, viewPositionAtEnd(setup), crypto.randomUUID());
          return { changes: [9], view };
        },
      ],
      [orpc.database.changeView.mutationKey(), () => ({ changes: [10] })],
      [orpc.database.removeView.mutationKey(), () => ({ changes: [11] })],
      // What these change shows before they are answered.
      [orpc.page.move.mutationKey(), () => ({ left: [], changes: [5] })],
      [orpc.page.moveSeveral.mutationKey(), () => ({ left: [], changes: [17] })],
      [orpc.page.removeSeveral.mutationKey(), () => ({ entries: ["several"] })],
      [orpc.page.setWide.mutationKey(), () => undefined],
      [orpc.page.setLocked.mutationKey(), () => undefined],
      [orpc.page.setStyle.mutationKey(), () => undefined],
      [
        orpc.page.remove.mutationKey(),
        (_, input) => ({ id: (input as { pageId: string }).pageId }),
      ],
      [orpc.project.remove.mutationKey(), (_, input) => input],
      // A Page's Project comes back first; a place that is gone leaves it directly in its Project.
      [
        orpc.trash.restore.mutationKey(),
        (client, input): Restored => {
          const trash = trashOf(client);
          const entry = trash.find(({ id }) => id === (input as { id: string }).id);
          if (!entry) throw new Error("That isn't in the Trash any more.");
          if (entry.kind === "project") {
            return { page: null, project: entry.project, property: null, rows: null };
          }
          if (entry.kind === "property") {
            const { databaseId } = entry;
            const holder = trash.find(({ pages }) => pages.some(({ id }) => id === databaseId));
            return {
              page: holder?.kind === "page" ? holder.pages[0]! : null,
              project: null,
              property: restoreProperty(client, entry),
              rows: null,
            };
          }
          if (entry.kind === "rows") {
            const { databaseId, rows: count } = entry;
            return { page: null, project: null, property: null, rows: { databaseId, count } };
          }
          const page = entry.pages[0]!;
          const holder = trash.find(({ id }) => id === page.projectId);
          const known = [
            ...(client.getQueryData<Page[]>(pagesQuery.queryKey) ?? []),
            ...(holder?.pages ?? []),
          ];
          const inPlace = !page.parentId || known.some(({ id }) => id === page.parentId);
          return {
            page: inPlace ? page : { ...page, workspaceId: null, parentId: null },
            project: holder?.kind === "project" ? holder.project : null,
            property: null,
            rows: null,
          };
        },
      ],
      [
        orpc.trash.deleteForGood.mutationKey(),
        (client, input) => {
          const { ids } = input as { ids: string[] };
          const goes = ({ id, pages }: TrashEntry) =>
            ids.includes(id) || ids.includes(pages[0]?.projectId ?? "");
          return {
            ids: trashOf(client)
              .filter(goes)
              .map(({ id }) => id),
          };
        },
      ],
    ] satisfies [QueryKey, Answer][]
  ).map(([key, answer]) => [hashKey(key), answer]),
);

/**
 * Stories have no server. A story answers a call itself (with a refusal, say) by giving
 * its mutation key a `mutationFn` with `setMutationDefaults`. Without that the calls in
 * `answers` are answered as the server answers them, and every other one fails as it
 * would without one.
 */
class StoryMutationCache extends MutationCache {
  override build<TData, TError, TVariables, TOnMutateResult>(
    client: QueryClient,
    options: MutationOptions<TData, TError, TVariables, TOnMutateResult>,
    state?: MutationState<TData, TError, TVariables, TOnMutateResult>,
  ) {
    const key = options.mutationKey;
    const answer = key && answers.get(hashKey(key));
    const mutationFn =
      (key && client.getMutationDefaults(key).mutationFn) ??
      (answer && (async (input: unknown) => answered(client, () => answer(client, input))));
    if (!mutationFn) return super.build(client, options, state);
    const withAnswer = (asked: typeof options) => ({ ...asked, mutationFn }) as typeof options;
    const mutation = super.build(client, withAnswer(options), state);
    // A component that renders before the call goes out gives its options anew.
    const setOptions = mutation.setOptions.bind(mutation);
    mutation.setOptions = (asked) => setOptions(withAnswer(asked));
    return mutation;
  }
}

/**
 * Every link to a file asks where that file is today, and what a story hasn't answered is
 * still being looked for: the link then shows what it was written as. A synced block that a
 * story says nothing of stands in no other Page. Other queries that nothing answered fail, so that a story can't forget them.
 */
class StoryQueryCache extends QueryCache {
  override build<TQueryFnData, TError, TData, TQueryKey extends QueryKey>(
    client: QueryClient,
    options: WithRequired<QueryOptions<TQueryFnData, TError, TData, TQueryKey>, "queryKey">,
    state?: QueryState<TData, TError>,
  ) {
    const query = super.build(client, options, state);
    const isAbout = (key: QueryKey) => partialMatchKey(options.queryKey, key);
    const isSynced = isAbout(orpc.page.withSynced.key());
    if (!isSynced && !isAbout(orpc.files.now.key())) return query;
    const queryFn = () =>
      isSynced ? Promise.resolve([] as TQueryFnData) : new Promise<TQueryFnData>(() => {});
    query.setOptions({ ...query.options, queryFn });
    // Each component that asks gives the query its own options.
    const setOptions = query.setOptions.bind(query);
    query.setOptions = (asked) => setOptions({ ...asked, queryFn });
    return query;
  }
}

export function storyQueryClient(): QueryClient {
  const queryClient = new QueryClient({
    // As in the app (src/rpc/query-client.ts), a call goes out offline too.
    defaultOptions: {
      queries: { staleTime: Infinity, retry: false, networkMode: "always" },
      mutations: { networkMode: "always" },
    },
    queryCache: new StoryQueryCache(),
    mutationCache: new StoryMutationCache(),
  });
  queryClient.setQueryData(settingsQuery.queryKey, defaultSettings);
  queryClient.setQueryData(ownThemesQuery.queryKey, []);
  queryClient.setQueryData(projectsQuery.queryKey, sampleProjects);
  queryClient.setQueryData(sessionsQuery.queryKey, sampleSessions);
  queryClient.setQueryData(workspacesQuery.queryKey, []);
  queryClient.setQueryData(pagesQuery.queryKey, []);
  queryClient.setQueryData(databasesQuery.queryKey, []);
  queryClient.setQueryData(openTasksQuery.queryKey, { statuses: [], tasks: [] });
  queryClient.setQueryData(trashQuery.queryKey, []);
  seedToday(queryClient);
  queryClient.setQueryData(dailyNotesQuery.queryKey, { databaseId: null, todaysId: null });
  seedTaskDatabases(queryClient, []);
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
