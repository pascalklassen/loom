// A file's git status letter (docs/STYLEGUIDE.md, Colour roles): M modified,
// U untracked, A added, ! conflicted. A letter as well as a colour, so it reads
// without colour; screen readers get the word. CSS draws the letter, so it
// isn't text: a tab named by its file alone may not show text its name lacks
// (axe's label-content-name-mismatch).

import { t } from "@loom/language";
import { cn } from "@loom/ui/lib/class-names";
import type { GitBadge } from "./git-query.ts";

const badgeStatus = {
  M: "modified",
  U: "untracked",
  A: "added",
  "!": "conflicted",
} as const satisfies Record<GitBadge, string>;

/** Each letter in words. */
export const gitBadgeWords = (badge: GitBadge): string => t(`git.status.${badgeStatus[badge]}`);

const colours: Record<GitBadge, string> = {
  M: "text-modified",
  U: "text-added",
  A: "text-added",
  "!": "text-destructive",
};

export function GitStatusBadge({ badge, className }: { badge: GitBadge; className?: string }) {
  return (
    <span
      title={gitBadgeWords(badge)}
      className={cn("shrink-0 font-mono text-2xs font-semibold", colours[badge], className)}
    >
      <span aria-hidden data-letter={badge} className="after:content-[attr(data-letter)]" />
      <span className="sr-only">{gitBadgeWords(badge)}</span>
    </span>
  );
}

/** Added and removed lines, as `+3 −1`. */
export function LineCounts({
  additions,
  deletions,
  className,
}: {
  additions: number;
  deletions: number;
  className?: string;
}) {
  return (
    <span className={cn("shrink-0 font-mono text-2xs whitespace-nowrap", className)}>
      <span aria-hidden>
        <span className="text-added">+{additions}</span>{" "}
        <span className="text-destructive">−{deletions}</span>
      </span>
      <span className="sr-only">
        {t("git.lineCounts", { added: String(additions), removed: String(deletions) })}
      </span>
    </span>
  );
}
