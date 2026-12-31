import { t } from "@loom/language";
import type { OptionColour } from "@loom/contract";
import type * as React from "react";
import { CheckIcon, LoaderCircleIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "@loom/ui/lib/class-names";

/** What an agent's work is waiting for: the person, nothing yet, or Landing. */
export type Status = "needs-you" | "working" | "ready";

/** What only a mark shows, in the caller's words: Loom itself is at work on it, or that failed. */
export type LoomStatus = "busy" | "failed";

const words: Record<Status, () => string> = {
  "needs-you": () => t("ui.needsYou"),
  working: () => t("ui.working"),
  ready: () => t("ui.readyToLand"),
};

const tagColours: Record<Status | "quiet" | "failed" | OptionColour, string> = {
  "needs-you": "bg-needs-you text-needs-you-foreground",
  working: "bg-working text-working-foreground",
  ready: "bg-ready text-ready-foreground",
  quiet: "bg-chip text-foreground",
  failed: "bg-chip text-destructive",
  red: "bg-tag-red text-foreground",
  orange: "bg-tag-orange text-foreground",
  yellow: "bg-tag-yellow text-foreground",
  green: "bg-tag-green text-foreground",
  teal: "bg-tag-teal text-foreground",
  blue: "bg-tag-blue text-foreground",
  purple: "bg-tag-purple text-foreground",
  pink: "bg-tag-pink text-foreground",
};

/**
 * A status in words, on its colour, beside a title or in a list. A state that is
 * none of the three has its own words, on the quiet fill of a chip. So have the
 * statuses of a Task and the values of a Choice, which the person named and may have
 * given a colour (apps/web/src/databases/values/option-tag.tsx). Where it may shrink it ends in "…".
 */
export function StatusTag({
  status,
  children,
  className,
}: (
  | { status: Status; children?: React.ReactNode }
  | { status: "quiet" | "failed" | OptionColour; children: React.ReactNode }
) & {
  /** Layout classes only. */
  className?: string;
}) {
  return (
    <span
      data-slot="status-tag"
      data-status={status}
      className={cn(
        "inline-flex h-5.5 shrink-0 items-center rounded-md px-2 text-2xs font-medium whitespace-nowrap",
        tagColours[status],
        className,
      )}
    >
      <span className="truncate">{children ?? words[status as Status]()}</span>
    </span>
  );
}

/** The fill that a tag of this colour has, as a sign before its name. */
export function ColourSwatch({ colour }: { colour: OptionColour | "quiet" }) {
  return (
    <span
      aria-hidden
      data-slot="colour-swatch"
      className={cn("size-4 shrink-0 rounded-sm border border-foreground/20", tagColours[colour])}
    />
  );
}

/**
 * A status as a mark at the end of a row, each with its own shape, so it reads
 * without colour: a dot (needs you), a ring (working), a check (ready to land),
 * a spinner (busy), a triangle (failed). It sits in an icon's 16 px box, and its
 * words are its name.
 */
export function StatusMark({
  status,
  label = words[status as Status](),
  className,
}: (
  | { status: Status; label?: undefined }
  /** What Loom does, or what failed: "Running setup", "Setup failed". */
  | { status: LoomStatus; label: string }
) & {
  /** Layout classes only. */
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-slot="status-mark"
      data-status={status}
      className={cn("inline-flex size-4 shrink-0 items-center justify-center", className)}
    >
      {status === "needs-you" && <span className="size-2 rounded-full bg-needs-you-foreground" />}
      {status === "working" && (
        <span className="size-2.5 rounded-full border-2 border-working-foreground" />
      )}
      {status === "ready" && (
        <CheckIcon aria-hidden className="size-3.5 text-ready-foreground" strokeWidth={3} />
      )}
      {status === "busy" && (
        <LoaderCircleIcon aria-hidden className="size-3.5 animate-spin text-muted-foreground" />
      )}
      {status === "failed" && (
        <TriangleAlertIcon aria-hidden className="size-3.5 text-destructive" />
      )}
    </span>
  );
}
