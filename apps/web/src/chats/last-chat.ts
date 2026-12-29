// The chat the person had open last in each checkout, while the window is
// open: where "Show the chats" goes, and which chat of a Project opens beside its
// code.

import { workspaceSession, type Session, type Workspace } from "@loom/contract";
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";
import { chatLink, newChatLink, workspaceLink, type Checkout } from "../shell/links.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { newChatComposerKey, newWorkspaceChatKey } from "./composer-store.ts";
import { sessionsQuery } from "./sessions-query.ts";

/** Stands for a chat before its first message, where a Session's id names one. */
export const newChat = "new";

/** Whose message box a chat has: what is typed or put into it is kept by this. */
export function composerKeyOf({ projectId, workspaceId }: Checkout, chat: string): string {
  if (chat !== newChat) return chat;
  return workspaceId ? newWorkspaceChatKey(workspaceId) : newChatComposerKey(projectId);
}

const last = new Map<string, string>();
const keyOf = ({ projectId, workspaceId }: Checkout) => workspaceId ?? projectId;

/** Notes the chat open in a checkout; null for a Workspace's own page, which shows its current one. */
export function rememberChat(checkout: Checkout, chatId: string | null): void {
  if (chatId) last.set(keyOf(checkout), chatId);
  else last.delete(keyOf(checkout));
}

/** Where a checkout's chat is: the one open last, else a Workspace's own page, else a new one. */
export function lastChatLink(router: AnyRouter, checkout: Checkout): NavigateOptions {
  const { projectId, workspaceId } = checkout;
  const chat = lastChat(router, checkout);
  if (chat) return chatLink(chat);
  return workspaceId ? workspaceLink({ projectId, id: workspaceId }) : newChatLink(checkout);
}

/**
 * The chat that opens beside a checkout's code: a Workspace's own, the one its
 * page shows, or the one open last in a Project; undefined before there is one. One
 * from before the Project had a repository can't open its code.
 */
export function checkoutsChat(router: AnyRouter, checkout: Checkout): string | undefined {
  if (checkout.workspaceId) return pagesChat(router, checkout);
  const chat = lastChat(router, checkout);
  return chat?.toolSet === "everything" ? chat.id : undefined;
}

/** The same beside a Page, which every chat can open. */
export function pagesChat(router: AnyRouter, checkout: Checkout): string | undefined {
  const { workspaceId } = checkout;
  if (!workspaceId) return lastChat(router, checkout)?.id;
  const workspaces: Workspace[] | undefined = router.options.context.queryClient.getQueryData(
    workspacesQuery.queryKey,
  );
  const workspace = workspaces?.find(({ id }) => id === workspaceId);
  return workspace && workspaceSession(workspace, sessionsIn(router))?.id;
}

const sessionsIn = (router: AnyRouter): Session[] =>
  router.options.context.queryClient.getQueryData(sessionsQuery.queryKey) ?? [];

/** The chat open last in a checkout, if it is still there. */
function lastChat(router: AnyRouter, checkout: Checkout): Session | undefined {
  const id = last.get(keyOf(checkout));
  return sessionsIn(router).find((session) => session.id === id);
}
