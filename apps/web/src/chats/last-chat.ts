// The chat the person had open last in each checkout, while the window is
// open: where "Show the chats" and "Add to agent context" go from Code.

import type { Session } from "@loom/contract";
import type { AnyRouter, NavigateOptions } from "@tanstack/react-router";
import { chatLink, newChatLink, workspaceLink, type Checkout } from "../shell/links.ts";
import { sessionsQuery } from "./sessions-query.ts";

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
  const sessions: Session[] =
    router.options.context.queryClient.getQueryData(sessionsQuery.queryKey) ?? [];
  const chat = sessions.find((session) => session.id === last.get(keyOf(checkout)));
  if (chat) return chatLink(chat);
  return workspaceId ? workspaceLink({ projectId, id: workspaceId }) : newChatLink(checkout);
}
