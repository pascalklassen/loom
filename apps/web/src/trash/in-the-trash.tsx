// The page at the address of something in the Trash: it says so, and offers the way
// back. Once that is restored the address shows it as before.

import type { TrashEntry } from "@loom/contract";
import { pageTitle } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { Database, FileText } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { backupDay } from "../backups/backup-words.ts";
import { PickedIcon } from "../pages/page-icon.tsx";
import { ProjectMark } from "../projects/project-mark.tsx";
import { Page } from "../shell/page.tsx";
import { useKnown } from "../shell/trail.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { restoreAndSay, useRestoring } from "./deleting.ts";
import { entryOfProject, useTrash } from "./trash-query.ts";
import { authorWords, entryTitle, wentAlong } from "./trash-words.ts";

export function InTheTrash({
  entry,
  pageId,
  wasOpen,
  others,
}: {
  entry: TrashEntry;
  /** The Page at the address, which may have gone with another or with its Project. */
  pageId?: string;
  /** Whether it was deleted while it showed: the focus was in what is gone. */
  wasOpen?: boolean;
  /** What there is to do besides. */
  others?: ReactNode;
}) {
  const queryClient = useQueryClient();
  const known = useKnown();
  const trash = useTrash();
  const now = useNow();
  const restoring = useRestoring(entry.id);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (wasOpen && document.activeElement === document.body) heading.current?.focus();
  }, [wasOpen]);

  const page = entry.pages.find(({ id }) => id === pageId);
  const itsProject = entry.kind === "page" && entryOfProject(trash, entry.pages[0]!.projectId);
  const along = wentAlong(entry, known);
  const wentWith =
    page &&
    page.id !== entry.id &&
    (entry.kind === "project" ? "trash.wentWithProject" : "trash.wentWith");
  const since = {
    day: backupDay(entry.at, now),
    author: authorWords(entry.by, known.sessions),
  };
  const Sign = page?.database ? Database : FileText;
  return (
    <Page>
      <div className="flex flex-col gap-2">
        {page ? (
          <span aria-hidden className="flex text-page-title leading-none [&>svg]:size-8">
            {page.icon === null ? (
              <Sign className="text-muted-foreground" />
            ) : (
              <PickedIcon icon={page.icon} />
            )}
          </span>
        ) : (
          entry.kind === "project" && <ProjectMark project={entry.project} size="page" />
        )}
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-page-title wrap-anywhere text-strong outline-none"
        >
          {page ? pageTitle(page) : entryTitle(entry)}
        </h1>
        <p className="text-row wrap-anywhere text-muted-foreground">
          {[
            ...(wentWith ? [t(wentWith, { title: entryTitle(entry) })] : []),
            (!page || page.id === entry.id) && along
              ? t("trash.sinceWith", { ...since, along })
              : t("trash.since", since),
            ...(itsProject
              ? [t("trash.projectComesToo", { project: entryTitle(itsProject) })]
              : []),
          ].join(" ")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={restoring} onClick={() => void restoreAndSay(queryClient, entry.id)}>
          {page && page.id !== entry.id
            ? t("trash.restoreQuoted", { title: entryTitle(entry) })
            : t("trash.restore")}
        </Button>
        {others}
      </div>
    </Page>
  );
}
