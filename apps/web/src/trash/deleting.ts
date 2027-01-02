// Deleting a Page, taking a Project out of Loom, and bringing them back: what a
// call changed is in this window's lists before the server's word of it arrives.

import {
  databaseOf,
  hasRepository,
  pagesAbove,
  pagesUnder,
  pageTitle,
  type Page,
  type Project,
  type Restored,
  type TrashEntry,
} from "@loom/contract";
import { listed, t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, useIsMutating, type QueryClient } from "@tanstack/react-query";
import { sessionsQuery } from "../chats/sessions-query.ts";
import {
  isBack,
  remember,
  rememberChanges,
  saidGone,
  wayBackFrom,
  type Way,
} from "../databases/ways-back.ts";
import { sayWithReason } from "../failure.ts";
import { addMade } from "../live/live-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { trashQuery } from "./trash-query.ts";
import { backWords, entryTitle, pagesInIt } from "./trash-words.ts";

/** Deletes a Page with all in it, at once; a line says so and offers Undo. */
export async function deletePage(queryClient: QueryClient, page: Page): Promise<void> {
  const database = databaseOf(queryClient.getQueryData(pagesQuery.queryKey) ?? [], page);
  const going = intoTheTrash(queryClient, page);
  const act =
    database &&
    remember(
      queryClient,
      database.id,
      going.then((entry) => entry && rowComes(queryClient, page)),
    );
  const entry = await going;
  if (!entry) return;
  const inside = pagesInIt(entry);
  const undo = act?.undo ?? (() => void restoreAndSay(queryClient, page.id));
  const line = toast(t("trash.pageDeleted", { title: pageTitle(page) }), {
    description: inside ? t("trash.itsInTheTrashWith", { inside }) : t("trash.itsInTheTrash"),
    action: { label: t("common.undo"), onClick: undo },
  });
  act?.saidBy(line);
  saidGone(page.id, line);
}

/**
 * Deletes several rows of a Database in one act; a line says so and offers Undo. False when
 * that failed, which it says too.
 */
export async function deletePages(
  queryClient: QueryClient,
  databaseId: string,
  rows: readonly Page[],
): Promise<boolean> {
  const going = rowsGo(queryClient, rows)();
  const act = remember(queryClient, databaseId, going);
  if (!(await going)) return false;
  act.saidBy(
    toast(t("trash.rowsDeleted", { count: rows.length }), {
      description: t("trash.theyAreInTheTrash"),
      action: { label: t("common.undo"), onClick: act.undo },
    }),
  );
  return true;
}

/** Puts them into the Trash. The way back is null when that failed, which it says. */
const rowsGo =
  (queryClient: QueryClient, rows: readonly Page[]): Way =>
  async () => {
    const all = queryClient.getQueryData(pagesQuery.queryKey) ?? [];
    const ids = new Set(rows.map(({ id }) => id));
    const going = all.filter((page) => ids.has(page.id) || isUnder(all, page, ids));
    const gone = new Set(going.map(({ id }) => id));
    queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
      pages?.filter(({ id }) => !gone.has(id)),
    );
    const deleting = new MutationObserver(
      queryClient,
      orpc.page.removeSeveral.mutationOptions({ networkMode: "always" }),
    );
    try {
      const { entries } = await deleting.mutate({ pageIds: [...ids] });
      return rowsCome(queryClient, rows, entries);
    } catch (error) {
      for (const page of going) addMade(queryClient, pagesQuery, page);
      sayWithReason(t("trash.rowsDeleteFailed", { count: rows.length }), error);
      return null;
    }
  };

const isUnder = (pages: readonly Page[], page: Page, ids: ReadonlySet<string>) =>
  pagesAbove(pages, page).some(({ id }) => ids.has(id));

/** Has them back, from their `entries` there. */
const rowsCome =
  (queryClient: QueryClient, rows: readonly Page[], entries: readonly string[]): Way =>
  async () =>
    (await wayBackFrom(queryClient, [], { restore: entries })()) && rowsGo(queryClient, rows);

/** The way back from making a row, and from having it back: it goes into the Trash. */
export const rowGoes =
  (queryClient: QueryClient, row: Page): Way =>
  async () => {
    const now = queryClient.getQueryData(pagesQuery.queryKey)?.find(({ id }) => id === row.id);
    return now && (await intoTheTrash(queryClient, now)) ? rowComes(queryClient, now) : null;
  };

/** The way back from deleting one. */
const rowComes =
  (queryClient: QueryClient, row: Page): Way =>
  async () =>
    (await restore(queryClient, row.id)) && rowGoes(queryClient, row);

/** Null when that failed, which it says. */
async function intoTheTrash(queryClient: QueryClient, page: Page): Promise<TrashEntry | null> {
  const { id } = page;
  const pages = [page, ...pagesUnder(queryClient.getQueryData(pagesQuery.queryKey) ?? [], id)];
  const entry: TrashEntry = { kind: "page", id, at: Date.now(), by: { kind: "person" }, pages };
  const deleting = new MutationObserver(queryClient, orpc.page.remove.mutationOptions());
  intoTrash(queryClient, entry);
  try {
    await deleting.mutate({ pageId: id });
  } catch (error) {
    outOfTrash(queryClient, entry);
    sayWithReason(t("trash.deleteFailed", { title: pageTitle(page) }), error);
    return null;
  }
  return entry;
}

/** Takes a Project out of Loom, into the Trash; a line says so and offers Undo. */
export const removeProject = (queryClient: QueryClient, project: Project): Promise<void> =>
  removeProjects(queryClient, [project]);

/** The same for several in one act, with one line and one Undo. */
export async function removeProjects(
  queryClient: QueryClient,
  projects: readonly Project[],
): Promise<void> {
  const removing = new MutationObserver(queryClient, orpc.project.remove.mutationOptions());
  const gone: Project[] = [];
  for (const project of projects) {
    const { id, name } = project;
    try {
      await removing.mutate({ id });
    } catch (error) {
      sayWithReason(t("trash.removeFailed", { project: name }), error);
      continue;
    }
    const pages = knownNow(queryClient).pages.filter((page) => page.projectId === id);
    const by = { kind: "person" } as const;
    intoTrash(queryClient, { kind: "project", id, at: Date.now(), by, project, pages });
    gone.push(project);
  }
  if (gone.length === 0) return;
  const bringBack = async () => {
    for (const { id } of gone) await restoreAndSay(queryClient, id);
  };
  const line = toast(t("trash.projectRemoved", { project: listed(gone.map(({ name }) => name)) }), {
    description:
      gone.length > 1
        ? t("trash.theyAreInTheTrash")
        : gone.some(hasRepository)
          ? t("trash.filesUntouched")
          : t("trash.itsInTheTrash"),
    action: { label: t("common.undo"), onClick: () => void bringBack() },
  });
  for (const { id } of gone) saidGone(id, line);
}

/**
 * Puts something in the Trash back where it was. Null when that failed, which it says. A
 * Property is taken back by Ctrl+Z in the Database `at`, which is its own unless said.
 */
export async function restore(
  queryClient: QueryClient,
  id: string,
  at?: string,
): Promise<Restored | null> {
  const trash = queryClient.getQueryData(trashQuery.queryKey) ?? [];
  const entry = trash.find((each) => each.id === id);
  const restoring = new MutationObserver(queryClient, orpc.trash.restore.mutationOptions());
  let back: Restored;
  const call = restoring.mutate({ id });
  if (entry?.kind === "property") {
    rememberChanges(
      queryClient,
      at ?? entry.databaseId,
      call.then(({ property }) => property),
    );
  }
  try {
    back = await call;
  } catch (error) {
    sayWithReason(
      entry ? t("trash.restoreFailed", { title: entryTitle(entry) }) : t("trash.restoreItFailed"),
      error,
    );
    return null;
  }
  const { page, project, property, rows } = back;
  const itsProject = trash.find((each) => each.id === project?.id);
  if (itsProject) outOfTrash(queryClient, itsProject);
  const itsPage = trash.find((each) => each.id === page?.id);
  if (itsPage) outOfTrash(queryClient, itsPage, page!);
  if (property) goneFromTrash(queryClient, [property.id]);
  if (rows && entry) outOfTrash(queryClient, entry);
  for (const each of [page, project, property]) if (each) isBack(each.id);
  return back;
}

/** The same where nothing else says what a Page brought back with it. */
export async function restoreAndSay(queryClient: QueryClient, id: string): Promise<void> {
  const back = await restore(queryClient, id);
  if (back?.page && back.project) toast(backWords(back, knownNow(queryClient)));
}

/** Whether something is on its way back. */
export function useRestoring(id: string): boolean {
  const restoring = useIsMutating({
    mutationKey: orpc.trash.restore.mutationKey(),
    predicate: ({ state }) => (state.variables as { id: string } | undefined)?.id === id,
  });
  return restoring > 0;
}

/** What Loom holds, as far as this window has heard. */
export const knownNow = (queryClient: QueryClient) => ({
  projects: queryClient.getQueryData(projectsQuery.queryKey) ?? [],
  workspaces: queryClient.getQueryData(workspacesQuery.queryKey) ?? [],
  sessions: queryClient.getQueryData(sessionsQuery.queryKey) ?? [],
  pages: queryClient.getQueryData(pagesQuery.queryKey) ?? [],
});

/** The Trash hears of it first, so that what shows the thing never finds it nowhere. */
function intoTrash(queryClient: QueryClient, entry: TrashEntry): void {
  addMade(queryClient, trashQuery, entry);
  const gone = new Set(entry.pages.map(({ id }) => id));
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (pages) =>
    pages?.filter(({ id }) => !gone.has(id)),
  );
  if (entry.kind !== "project") return;
  queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (projects) =>
    projects?.filter(({ id }) => id !== entry.id),
  );
}

/** `page` is the one the entry is about, where it is now. */
function outOfTrash(queryClient: QueryClient, entry: TrashEntry, page?: Page): void {
  if (entry.kind === "project") addMade(queryClient, projectsQuery, entry.project);
  for (const each of entry.pages) {
    addMade(queryClient, pagesQuery, each.id === page?.id ? page : each);
  }
  goneFromTrash(queryClient, [entry.id]);
}

export function goneFromTrash(queryClient: QueryClient, ids: readonly string[]): void {
  queryClient.setQueryData<TrashEntry[]>(trashQuery.queryKey, (trash) =>
    trash?.filter(({ id }) => !ids.includes(id)),
  );
}
