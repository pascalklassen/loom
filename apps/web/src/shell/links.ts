// The address of each kind of thing that opens as a page. Everything that
// links to one, or goes there, takes it from here; the routes under
// `src/routes` answer.

import type { Page, Session, Workspace } from "@loom/contract";
import type { CodeSearch, PageSearch } from "../search.ts";

/** A Project's main checkout, or one of its Workspaces: where chats and Code belong. */
export interface Checkout {
  projectId: string;
  workspaceId?: string | null;
}

/** Where Loom opens. */
export const homeLink = { to: "/" } as const;
export const inboxLink = { to: "/inbox" } as const;
/** What was deleted, until it is restored or deleted for good. */
export const trashLink = { to: "/trash" } as const;
export const settingsLink = { to: "/settings" } as const;
/** Sections of Settings, by their anchors. */
export const backupsLink = { to: "/settings", hash: "backups" } as const;
export const doctorLink = { to: "/settings", hash: "doctor" } as const;

export function projectLink(projectId: string) {
  return { to: "/projects/$projectId", params: { projectId } } as const;
}

/** Its name, its base branch and its commands. */
export function projectSettingsLink(projectId: string) {
  return { to: "/projects/$projectId/settings", params: { projectId } } as const;
}

/** A Workspace: its state, and the chat its agent works in. */
export function workspaceLink({ projectId, id }: Pick<Workspace, "projectId" | "id">) {
  return {
    to: "/projects/$projectId/workspaces/$workspaceId",
    params: { projectId, workspaceId: id },
  } as const;
}

/** The page of a Project or a Workspace itself. */
export function checkoutLink({ projectId, workspaceId }: Checkout) {
  return workspaceId ? workspaceLink({ projectId, id: workspaceId }) : projectLink(projectId);
}

/** A chat, of a Project or of none. The address of a Workspace's current one leads on to the Workspace. */
export function chatLink({
  id,
  projectId,
  workspaceId,
}: Pick<Session, "id" | "projectId" | "workspaceId">) {
  if (projectId === null) return { to: "/chats/$chatId", params: { chatId: id } } as const;
  return workspaceId
    ? ({
        to: "/projects/$projectId/workspaces/$workspaceId/chats/$chatId",
        params: { projectId, workspaceId, chatId: id },
      } as const)
    : ({
        to: "/projects/$projectId/chats/$chatId",
        params: { projectId, chatId: id },
      } as const);
}

/** A chat before its first message. */
export function newChatLink({ projectId, workspaceId }: Checkout) {
  return workspaceId
    ? ({
        to: "/projects/$projectId/workspaces/$workspaceId/chats/new",
        params: { projectId, workspaceId },
      } as const)
    : ({ to: "/projects/$projectId/chats/new", params: { projectId } } as const);
}

/** A Page, wherever it is: moving it leaves its address alone. */
export function pageLink({ id }: Pick<Page, "id">) {
  return { to: "/pages/$pageId", params: { pageId: id } } as const;
}

/** A Page with its history beside it, or an old Version in its place. */
export function pageHistoryLink(page: Pick<Page, "id">, history: PageSearch["history"]) {
  return { ...pageLink(page), search: { history } } as const;
}

/** A Page with a chat beside it: a Session's id, or `new`. */
export function pageChatLink(page: Pick<Page, "id">, chat: string) {
  return { ...pageLink(page), search: { chat } } as const;
}

/** The files, changes and editors of a checkout, at a tab, a panel or with a chat when one is named. */
export function codeLink({ projectId, workspaceId }: Checkout, search: CodeSearch = {}) {
  return workspaceId
    ? ({
        to: "/projects/$projectId/workspaces/$workspaceId/code",
        params: { projectId, workspaceId },
        search,
      } as const)
    : ({ to: "/projects/$projectId/code", params: { projectId }, search } as const);
}

/**
 * Over a link to the Code that shows on a wide screen: the address as it is, with
 * its tab and its chat, so it adds no step. On a phone the plain link leads to the list.
 */
export const sameCode = { search: true, state: true } as const;
