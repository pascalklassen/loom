import { Button } from "@loom/ui/components/button";
import { Link } from "@tanstack/react-router";
import { Maximize2, X } from "lucide-react";
import { ChatView } from "../chats/chat-view.tsx";
import { useSessions } from "../chats/sessions-query.ts";
import type { BesideTarget } from "../search.ts";

/** What `?beside=` names, next to the main pane. Back closes it again. */
export function BesidePane({ target }: { target: BesideTarget }) {
  const chatId = target.slice("chat:".length);
  const sessions = useSessions();
  const chat = sessions?.find((session) => session.id === chatId);

  const close = (
    <Button variant="ghost" size="icon-sm" asChild>
      <Link to="." search={(prev) => ({ ...prev, beside: undefined })} aria-label="Close">
        <X />
      </Link>
    </Button>
  );

  return (
    <section aria-label="Beside" className="flex h-full flex-col bg-card text-card-foreground">
      {chat ? (
        <ChatView
          key={chat.id}
          sessionId={chat.id}
          actions={
            <>
              <Button variant="ghost" size="icon-sm" asChild>
                <Link
                  to="/projects/$projectId/chats/$chatId"
                  params={{ projectId: chat.projectId, chatId: chat.id }}
                  search={(prev) => ({ ...prev, beside: undefined })}
                  aria-label="Open in the main pane"
                >
                  <Maximize2 />
                </Link>
              </Button>
              {close}
            </>
          }
        />
      ) : (
        <>
          <header className="flex h-11 items-center gap-1 border-b px-3">
            <h2 className="flex-1 truncate text-row font-medium">
              {sessions ? "Chat not found" : "Loading…"}
            </h2>
            {close}
          </header>
          {sessions && (
            <p className="p-4 text-row text-muted-foreground">This Chat is no longer in Loom.</p>
          )}
        </>
      )}
    </section>
  );
}
