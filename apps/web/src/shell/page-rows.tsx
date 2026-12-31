// A list on a page, such as a Project's Chats: a row for each thing, with an
// icon, its name, and quiet facts at its end. The whole row opens the thing.

import { GlidingItems } from "@loom/ui/components/gliding";
import { Link, type NavigateOptions } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { longAge, shortAge, useNow } from "../workspaces/workspace-age.ts";

export function PageRows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <GlidingItems>
      <ul aria-label={label} className="-mx-2 flex flex-col">
        {children}
      </ul>
    </GlidingItems>
  );
}

export function PageRow({
  icon,
  title,
  link,
  where,
  status,
  at,
  outcome,
  under,
}: {
  icon: ReactNode;
  title: string;
  link: NavigateOptions;
  /** What it is in, on a page that lists things of several places. */
  where?: string | undefined;
  /** How it is doing, when that is worth a word. */
  status?: ReactNode;
  /** When it last moved; absent where `outcome` says it. */
  at?: number;
  /** What became of it, in words or as a button that folds `under` open; under the name on a phone. */
  outcome?: ReactNode;
  under?: ReactNode;
}) {
  const now = useNow();
  return (
    <li>
      <div
        data-outcome={outcome ? true : undefined}
        className="relative flex min-h-list-row items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground max-sm:data-outcome:[&>svg]:mt-0.5 max-sm:data-outcome:[&>svg]:self-start"
      >
        {icon}
        <span className="flex min-w-0 flex-1 items-center gap-x-3 max-sm:flex-col max-sm:items-start">
          <Link
            {...link}
            title={title}
            className="max-w-full min-w-0 truncate text-row font-medium text-strong outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring sm:flex-1"
          >
            {title}
          </Link>
          {where && (
            <span className="max-w-full truncate text-2xs text-muted-foreground sm:max-w-56">
              {where}
            </span>
          )}
          {outcome}
        </span>
        {status}
        {at !== undefined && (
          <time
            dateTime={new Date(at).toISOString()}
            title={longAge(at, now)}
            className="min-w-8 shrink-0 text-right text-2xs text-muted-foreground tabular-nums"
          >
            {shortAge(at, now)}
          </time>
        )}
      </div>
      {under}
    </li>
  );
}

/** A status in words that has no colour of its own; `failed` ones are errors. */
export function QuietStatus({ failed, children }: { failed?: boolean; children: ReactNode }) {
  return (
    <span
      data-failed={failed || undefined}
      className="shrink-0 text-2xs text-muted-foreground data-failed:text-destructive"
    >
      {children}
    </span>
  );
}
