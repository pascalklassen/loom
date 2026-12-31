// The Trash: everything that was deleted, the newest on top, with the way back for
// each. It leaves only by the person's word: restored here, or deleted for good.

import type { TrashEntry } from "@loom/contract";
import { t } from "@loom/language";
import { GlidingItems } from "@loom/ui/components/gliding";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { Link, type NavigateOptions } from "@tanstack/react-router";
import { Ellipsis, Rows3 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { backupTitle } from "../backups/backup-words.ts";
import { TypeSign } from "../databases/property-types.tsx";
import { withReason } from "../failure.ts";
import { useFoundInTrash } from "../palette/found.ts";
import { focusedNow } from "../workspaces/workspace-commands.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { pageLink, projectLink, trashLink } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { Page } from "../shell/page.tsx";
import { thingOf } from "../shell/things.tsx";
import { step, useKnown } from "../shell/trail.ts";
import { knownNow, restore, useRestoring } from "./deleting.ts";
import { ForGoodDialog, type Asked } from "./for-good-dialog.tsx";
import { useTrash, withTrash } from "./trash-query.ts";
import { authorWords, backWords, databaseTitle, entryTitle, wentAlong } from "./trash-words.ts";

/** What was restored from here since the page opened. */
interface Back {
  id: string;
  words: string;
  link: NavigateOptions;
}

export function TrashPage({ find }: { find?: string | undefined }) {
  const queryClient = useQueryClient();
  const trash = useTrash();
  const searched = useFoundInTrash(find);
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [back, setBack] = useState<Back[]>([]);
  if (!trash || (find && !searched.ids && !searched.failure)) {
    return <Note busy>{t("trash.loading")}</Note>;
  }
  const { ids } = searched;
  const listed = find && ids ? trash.filter(({ id }) => ids.includes(id)) : trash;

  const ask = (about: Asked) => {
    opener.current = focusedNow();
    setAsked(about);
  };
  const putBack = async ({ id }: TrashEntry) => {
    const restored = await restore(queryClient, id);
    if (!restored) return;
    const words = backWords(restored, knownNow(queryClient));
    const { page, property, rows } = restored;
    const inside = property ?? rows;
    const at = inside ? { id: inside.databaseId } : page;
    const link = at ? pageLink(at) : projectLink(id);
    setBack((before) => [{ id, words, link }, ...before.filter((each) => each.id !== id)]);
  };
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 ref={title} tabIndex={-1} className="text-page-title text-strong outline-none">
          {t("trash.title")}
        </h1>
        {trash.length > 0 && !find && (
          <Button variant="outline" onClick={() => ask({ all: trash })}>
            {t("trash.empty")}
          </Button>
        )}
      </div>
      {find && (
        <div className="flex min-h-10 items-center justify-between gap-3 rounded-lg bg-card py-1 pr-1.5 pl-3 text-row">
          <p className="min-w-0 wrap-anywhere">
            {searched.failure
              ? `${withReason(t("trash.searchFailed", { find }), searched.failure)} ${t("trash.thisIsAll")}`
              : t("trash.onlyFound", { find })}
          </p>
          <Button variant="ghost" size="sm" className="shrink-0" asChild>
            <Link {...trashLink}>{t("trash.showAll")}</Link>
          </Button>
        </div>
      )}
      <Restored back={back} />
      {listed.length === 0 ? (
        <p className="text-row text-muted-foreground">
          {find && trash.length > 0 ? t("trash.nothingFound", { find }) : t("trash.nothing")}
        </p>
      ) : (
        <GlidingItems>
          <ul aria-label={t("trash.deleted")} className="-mx-2 flex flex-col max-sm:divide-y">
            {listed.map((entry) => (
              <Row
                key={entry.id}
                entry={entry}
                trash={trash}
                onRestore={() => void putBack(entry)}
                onDelete={() => ask({ one: entry })}
              />
            ))}
          </ul>
        </GlidingItems>
      )}
      <ForGoodDialog
        asked={asked}
        onClose={() => setAsked(null)}
        returnFocus={() => (opener.current?.isConnected ? opener.current : title.current)?.focus()}
      />
    </Page>
  );
}

/** Says where each is again, with the way to it. The newest takes the focus its row had. */
function Restored({ back }: { back: Back[] }) {
  const list = useRef<HTMLUListElement>(null);
  const newest = back[0];
  useEffect(() => {
    if (newest) list.current?.querySelector("a")?.focus();
  }, [newest]);
  return (
    <ul
      ref={list}
      aria-label={t("trash.restored")}
      aria-live="polite"
      className="flex flex-col gap-1 empty:hidden"
    >
      {back.map(({ id, words, link }) => (
        <li
          key={id}
          className="flex min-h-10 items-center justify-between gap-2 rounded-lg bg-card py-1 pr-1.5 pl-3 text-row"
        >
          <span className="min-w-0 wrap-anywhere">{words}</span>
          <Button variant="ghost" size="sm" asChild>
            <Link {...link}>{t("common.open")}</Link>
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Row({
  entry,
  trash,
  onRestore,
  onDelete,
}: {
  entry: TrashEntry;
  trash: readonly TrashEntry[];
  onRestore: () => void;
  onDelete: () => void;
}) {
  const known = useKnown();
  const now = useNow();
  const restoring = useRestoring(entry.id);
  const everything = withTrash(known, trash);
  const isInside = entry.kind === "property" || entry.kind === "rows";
  const thing = isInside ? undefined : thingOf(step[entry.kind](entry.id), everything);
  const title = entryTitle(entry);
  const from = isInside
    ? t(entry.kind === "rows" ? "trash.rowsOf" : "trash.propertyOf", {
        database: databaseTitle(entry.databaseId, everything),
      })
    : entry.kind === "project"
      ? t("trash.project")
      : thing?.within.join(" › ");
  const along = wentAlong(entry, known);
  return (
    <li className="flex min-h-13 items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent max-sm:flex-wrap max-sm:rounded-none max-sm:py-2.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
      {entry.kind === "property" ? <TypeSign type={entry.property.type} /> : thing?.icon}
      {entry.kind === "rows" && <Rows3 />}
      <span className="flex min-w-0 flex-1 flex-col max-sm:basis-[calc(100%-3rem)]">
        <span title={title} className="truncate text-row font-medium text-strong">
          {title}
        </span>
        <span className="text-2xs wrap-anywhere text-muted-foreground">
          {[from, along && t("trash.withAlong", { along })].filter(Boolean).join(", ")}
        </span>
      </span>
      <span className="max-w-56 text-right text-2xs text-muted-foreground max-sm:max-w-none max-sm:flex-1 max-sm:pl-6.5 max-sm:text-left">
        <time dateTime={new Date(entry.at).toISOString()}>{backupTitle(entry.at, now)}</time>,{" "}
        {t("trash.by", { author: authorWords(entry.by, known.sessions) })}
      </span>
      <Button
        variant="outline"
        size="sm"
        aria-label={t("trash.restoreNamed", { title })}
        disabled={restoring}
        onClick={onRestore}
      >
        {t("trash.restore")}
      </Button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t("trash.moreFor", { title })}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            {t("trash.deleteForGood")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
