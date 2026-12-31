// A checkout's chat beside a page of its (`shell/side-place.tsx`): the chat
// itself, as its own page shows it, with the ways to the other ones, a new one and that page.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { touchSized } from "@loom/ui/lib/touch";
import { Link, useRouter } from "@tanstack/react-router";
import { Maximize2, SquarePen } from "lucide-react";
import { useEffect } from "react";
import { useFindItem } from "../find/use-find-item.ts";
import { copyLinkItem } from "../shell/copy-link.ts";
import { newWindowItems } from "../shell/open-in-window.ts";
import { MoreMenu } from "../shell/corner-menu.tsx";
import { chatLink, newChatLink, type Checkout } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { SidePlace } from "../shell/side-place.tsx";
import { belongsTo, NewChat, notHere, useChatFolder } from "./chat-page.tsx";
import { ChatSwitcher } from "./chat-switcher.tsx";
import { newChat, rememberChat } from "./last-chat.ts";
import { useSessions } from "./sessions-query.ts";
import { ThreadView } from "./thread-view.tsx";

export function SideChat({
  checkout,
  chat,
  turnTo,
  started,
  floats,
  close,
}: {
  checkout: Checkout;
  /** A Session's id, or `newChat`. */
  chat: string;
  /** The person wants another chat here, by its id, or a `newChat`. */
  turnTo: (chat: string) => void;
  /** The new chat got its first message, and is this Session now. */
  started: (chatId: string) => void;
  /** Over the page instead of beside it. */
  floats?: boolean;
  close: () => void;
}) {
  const sessions = useSessions();
  const found = sessions?.find(({ id }) => id === chat);
  const session = found && belongsTo(found, checkout) ? found : undefined;
  const folder = useChatFolder(session);
  const chats = sessions?.filter((each) => belongsTo(each, checkout)) ?? [];
  const title = session?.title ?? (chat === newChat ? t("things.newChat") : t("things.chat"));
  // It is where the person writes next, unless that would bring up a keyboard over it.
  const autoFocus = !touchSized();

  // The Project's chat that opens here again. A Workspace has a current one.
  const { projectId, workspaceId } = checkout;
  const shownId = session?.id;
  useEffect(() => {
    if (shownId && !workspaceId) rememberChat({ projectId }, shownId);
  }, [shownId, projectId, workspaceId]);

  const router = useRouter();
  const findItem = useFindItem({ beside: true });
  const page = session ? chatLink(session) : chat === newChat ? newChatLink(checkout) : undefined;
  return (
    <SidePlace
      of="chat"
      title={title}
      picker={
        chats.some(({ id }) => id !== chat) ? (
          <ChatSwitcher title={title} chat={chat} chats={chats} turnTo={turnTo} />
        ) : undefined
      }
      floats={floats}
      close={close}
      actions={
        <>
          {chat !== newChat && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("things.newChat")}
              title={t("things.newChat")}
              onClick={() => turnTo(newChat)}
            >
              <SquarePen />
            </Button>
          )}
          {page && (
            <Button variant="ghost" size="icon-sm" asChild>
              <Link {...page} aria-label={t("chats.openAsPage")} title={t("chats.asPage")}>
                <Maximize2 />
              </Link>
            </Button>
          )}
          {/* On a phone it covers the page, and the top bar's "…" is the page's. */}
          {session && (
            <span className="flex md:hidden">
              <MoreMenu
                of={session.title}
                items={[
                  findItem,
                  ...newWindowItems(router, chatLink(session)),
                  copyLinkItem(router, chatLink(session)),
                ]}
              />
            </span>
          )}
        </>
      }
    >
      {chat === newChat ? (
        <div className="flex min-h-0 flex-1 flex-col justify-end overflow-y-auto">
          <NewChat checkout={checkout} autoFocus={autoFocus} onStarted={({ id }) => started(id)} />
        </div>
      ) : session ? (
        <ThreadView
          key={session.id}
          sessionId={session.id}
          checkout={folder}
          autoFocus={autoFocus}
        />
      ) : sessions ? (
        <Note>{notHere(checkout)}</Note>
      ) : (
        <Note busy>{t("chats.loading")}</Note>
      )}
    </SidePlace>
  );
}
