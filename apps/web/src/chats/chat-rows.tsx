// Chats as rows on a page, each with its state, each opening its chat.

import type { Session } from "@loom/contract";
import { StatusTag } from "@loom/ui/components/status";
import { GitPullRequestArrow, MessageCircle } from "lucide-react";
import { chatLink } from "../shell/links.ts";
import { PageRow, PageRows, QuietStatus } from "../shell/page-rows.tsx";
import { stateLabel } from "./session-state.tsx";

export function ChatRows({
  chats,
  label,
  where,
}: {
  chats: readonly Session[];
  label: string;
  /** Names what a chat is in, where the page lists chats of several places. */
  where?: (chat: Session) => string | undefined;
}) {
  return (
    <PageRows label={label}>
      {chats.map((chat) => (
        <PageRow
          key={chat.id}
          icon={
            chat.workspaceId ? <GitPullRequestArrow aria-hidden /> : <MessageCircle aria-hidden />
          }
          title={chat.title}
          link={chatLink(chat)}
          where={where?.(chat)}
          status={<ChatStatus chat={chat} />}
          at={chat.updatedAt}
        />
      ))}
    </PageRows>
  );
}

/** Nothing for one that is done: most are. */
function ChatStatus({ chat }: { chat: Session }) {
  if (chat.state === "needs-you" || chat.state === "working") {
    return <StatusTag status={chat.state} />;
  }
  const failed = chat.state === "idle" && chat.lastTurn?.verdict === "failure";
  if (!failed && chat.state === "idle") return null;
  return <QuietStatus failed={failed}>{stateLabel(chat)}</QuietStatus>;
}
