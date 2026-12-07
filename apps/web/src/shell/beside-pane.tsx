import { Button } from "@loom/ui/components/button";
import { Link } from "@tanstack/react-router";
import { Maximize2, X } from "lucide-react";
import type { BesideTarget } from "../search.ts";
import { findChat, placeholderProjects } from "./placeholder-data.ts";

/** What `?beside=` names, next to the main pane. Back closes it again. */
export function BesidePane({ target }: { target: BesideTarget }) {
  const chatId = target.slice("chat:".length);
  const chat = findChat(chatId);
  const project = placeholderProjects.find((candidate) =>
    candidate.chats.some((candidateChat) => candidateChat.id === chatId),
  );

  return (
    <section aria-label="Beside" className="flex h-full flex-col bg-card text-card-foreground">
      <header className="flex h-11 items-center gap-1 border-b px-3">
        <h2 className="flex-1 truncate text-row font-medium">{chat?.title ?? "Chat not found"}</h2>
        {project && chat && (
          <Button variant="ghost" size="icon-sm" asChild>
            <Link
              to="/projects/$projectId/chats/$chatId"
              params={{ projectId: project.id, chatId: chat.id }}
              search={(prev) => ({ ...prev, beside: undefined })}
              aria-label="Open in the main pane"
            >
              <Maximize2 />
            </Link>
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" asChild>
          <Link to="." search={(prev) => ({ ...prev, beside: undefined })} aria-label="Close">
            <X />
          </Link>
        </Button>
      </header>
      <div className="p-4 text-sm text-muted-foreground">
        The chat arrives in phase 4. This pane shows it beside whatever is open.
      </div>
    </section>
  );
}
