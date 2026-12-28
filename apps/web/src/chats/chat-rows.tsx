// Chats as rows on a page, each with its state, each opening its chat.

import type { Session } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import { chatLink } from "../shell/links.ts";
import { SessionStateIcon, stateLabel } from "./session-state.tsx";

export function ChatRows({ chats, label }: { chats: Session[]; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {chats.map((chat) => (
        <li
          key={chat.id}
          className="relative flex min-h-list-row items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-accent hover:text-accent-foreground"
        >
          <SessionStateIcon session={chat} />
          <Link
            {...chatLink(chat)}
            // The whole row opens the chat.
            className="min-w-0 flex-1 truncate text-row outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {chat.title}
          </Link>
          <span className="shrink-0 text-2xs text-muted-foreground">{stateLabel(chat)}</span>
        </li>
      ))}
    </ul>
  );
}
