// A place's threads as rows: each opens its thread, as a tab in the wide
// workbench (the Threads panel, a place's Overview).

import type { Session } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import { SessionStateIcon, stateLabel } from "./session-state.tsx";
import { threadLink } from "./threads.ts";

export function ThreadRows({
  threads,
  current,
  shown,
  label = "Threads",
}: {
  threads: Session[];
  /** The Workspace's current Session, which its row says. */
  current?: string | null;
  /** The thread whose tab shows. */
  shown?: string | null;
  label?: string;
}) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {threads.map((thread) => (
        <li
          key={thread.id}
          className="relative flex items-center gap-2 min-h-list-row rounded-lg px-2 py-1.5 hover:bg-accent hover:text-accent-foreground"
        >
          <SessionStateIcon session={thread} />
          <Link
            {...threadLink(thread)}
            aria-current={thread.id === shown ? "true" : undefined}
            // The whole row opens the thread.
            className="min-w-0 flex-1 truncate text-row outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring aria-[current]:font-medium aria-[current]:text-strong"
          >
            {thread.title}
          </Link>
          <span className="shrink-0 text-2xs text-muted-foreground">
            {thread.id === current ? "Current · " : ""}
            {stateLabel(thread)}
          </span>
        </li>
      ))}
    </ul>
  );
}
