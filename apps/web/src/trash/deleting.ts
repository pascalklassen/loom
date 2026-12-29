// Deleting a Page, taking a Project out of Loom, and bringing them back: what a
// call changed is in this window's lists before the server's word of it arrives.

import {
  hasRepository,
  pagesUnder,
  pageTitle,
  type Page,
  type Project,
  type Restored,
  type TrashEntry,
} from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { MutationObserver, useIsMutating, type QueryClient } from "@tanstack/react-query";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { addMade } from "../live/live-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { trashQuery } from "./trash-query.ts";
import { backWords, entryTitle, pagesInIt } from "./trash-words.ts";

/** Deletes a Page with all in it, at once; a line says so and offers Undo. */
export async function deletePage(queryClient: QueryClient, page: Page): Promise<void> {
  const { id } = page;
  const pages = [page, ...pagesUnder(queryClient.getQueryData(pagesQuery.queryKey) ?? [], id)];
  const entry: TrashEntry = { kind: "page", id, at: Date.now(), by: { kind: "person" }, pages };
  const deleting = new MutationObserver(queryClient, orpc.page.remove.mutationOptions());
  intoTrash(queryClient, entry);
  try {
    await deleting.mutate({ pageId: id });
  } catch (error) {
    outOfTrash(queryClient, entry);
    toast.error(`Couldn't delete “${pageTitle(page)}”: ${(error as Error).message}`);
    return;
  }
  const inside = pagesInIt(entry);
  toast(`Deleted “${pageTitle(page)}”`, {
    description: `It's in the Trash${inside && `, with ${inside}`}.`,
    action: { label: "Undo", onClick: () => void restoreAndSay(queryClient, id) },
  });
}

/** Takes a Project out of Loom, into the Trash; a line says so and offers Undo. */
export async function removeProject(queryClient: QueryClient, project: Project): Promise<void> {
  const { id, name } = project;
  const removing = new MutationObserver(queryClient, orpc.project.remove.mutationOptions());
  try {
    await removing.mutate({ id });
  } catch (error) {
    toast.error(`Couldn't remove ${name}: ${(error as Error).message}`);
    return;
  }
  const pages = knownNow(queryClient).pages.filter((page) => page.projectId === id);
  const by = { kind: "person" } as const;
  intoTrash(queryClient, { kind: "project", id, at: Date.now(), by, project, pages });
  toast(`Removed ${name}`, {
    description: `It's in the Trash.${hasRepository(project) ? " Its files are untouched." : ""}`,
    action: { label: "Undo", onClick: () => void restoreAndSay(queryClient, id) },
  });
}

/** Puts something in the Trash back where it was. Null when that failed, which it says. */
export async function restore(queryClient: QueryClient, id: string): Promise<Restored | null> {
  const trash = queryClient.getQueryData(trashQuery.queryKey) ?? [];
  const entry = trash.find((each) => each.id === id);
  const restoring = new MutationObserver(queryClient, orpc.trash.restore.mutationOptions());
  let back: Restored;
  try {
    back = await restoring.mutate({ id });
  } catch (error) {
    const title = entry ? `“${entryTitle(entry)}”` : "it";
    toast.error(`Couldn't restore ${title}: ${(error as Error).message}`);
    return null;
  }
  const { page, project, property } = back;
  const itsProject = trash.find((each) => each.id === project?.id);
  if (itsProject) outOfTrash(queryClient, itsProject);
  const itsPage = trash.find((each) => each.id === page?.id);
  if (itsPage) outOfTrash(queryClient, itsPage, page!);
  if (property) goneFromTrash(queryClient, [property.id]);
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
