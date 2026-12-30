// A Page's history beside it: every Version of the last 30 days by day, with who
// made it, then one a day. Choosing one shows it in the Page's place.

import { t } from "@loom/language";
import { keptWholeSince, type Page, type PageVersion } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { GitPullRequestArrow, MessageCircle } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { useSessions } from "../chats/sessions-query.ts";
import { dayInWords, timeInWords } from "../day-words.ts";
import { withReason } from "../failure.ts";
import { chatLink, workspaceLink } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { SidePlace } from "../shell/side-place.tsx";
import { capitalized } from "../words.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { closeHistory, showVersion } from "./history-place.ts";
import { versionsQuery } from "./history-query.ts";
import { authorInWords, chatOf, didInWords, reasonInWords, workspaceOf } from "./version-words.ts";

export function PageHistory({
  page,
  chosen,
}: {
  page: Page;
  /** The Version that shows in the Page's place. */
  chosen: number | undefined;
}) {
  const router = useRouter();
  const { data: versions, error } = useQuery(versionsQuery(page));
  return (
    <SidePlace
      of="history"
      title={t("shell.history.name")}
      close={() => closeHistory(router, page)}
    >
      {versions ? (
        <Versions
          versions={versions}
          chosen={chosen ?? versions[0]?.id}
          choose={(id) => showVersion(router, page, id)}
        />
      ) : error ? (
        <Note>{withReason(t("pages.history.loadFailed"), error)}</Note>
      ) : (
        <Note busy>{t("pages.history.loading")}</Note>
      )}
    </SidePlace>
  );
}

function Versions({
  versions,
  chosen,
  choose,
}: {
  versions: readonly PageVersion[];
  chosen: number | undefined;
  choose: (id: number) => void;
}) {
  const now = useNow();
  const list = useRef<HTMLDivElement>(null);
  const newest = versions[0]?.id;
  const opened = useRef(false);
  // It was opened for the list, so the keyboard goes there; and back there once the
  // Version that had it has made way.
  useEffect(() => {
    if (opened.current && document.activeElement !== document.body) return;
    opened.current = true;
    list.current?.querySelector<HTMLElement>("[aria-current=true]")?.focus();
  }, [chosen, newest]);

  return (
    <div
      ref={list}
      className="flex min-h-0 flex-1 scroll-room-2 flex-col gap-4 overflow-y-auto pb-4 pl-2"
    >
      {byDay(versions, now).map(({ title, versions: inIt, older }) => (
        <Day key={title} title={title}>
          {inIt.map((version) => (
            <VersionRow
              key={version.id}
              version={version}
              isOlder={older}
              isNow={version.id === newest}
              isChosen={version.id === chosen}
              now={now}
              choose={() => choose(version.id)}
            />
          ))}
        </Day>
      ))}
    </div>
  );
}

function Day({ title, children }: { title: string; children: React.ReactNode }) {
  const label = useId();
  return (
    <section aria-labelledby={label}>
      <h3 id={label} className="px-2 py-1 text-xs font-medium text-muted-foreground">
        {title}
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

function VersionRow({
  version,
  isOlder,
  isNow,
  isChosen,
  now,
  choose,
}: {
  version: PageVersion;
  /** Of its day it is the one that is left. */
  isOlder: boolean;
  isNow: boolean;
  isChosen: boolean;
  now: number;
  choose: () => void;
}) {
  const when = isOlder ? capitalized(dayInWords(version.at, now)) : timeInWords(version.at);
  const reason = reasonInWords(version, now);
  const chat = chatOf(version, useSessions());
  const workspace = workspaceOf(version, useQuery(workspacesQuery).data);
  const from =
    (chat && { title: chat.title, link: chatLink(chat), Sign: MessageCircle }) ??
    (workspace && {
      title: workspace.title,
      link: workspaceLink(workspace),
      Sign: GitPullRequestArrow,
    });
  const whenWidth = isOlder ? "min-w-22" : "min-w-18";
  return (
    <li
      className={cn(
        "relative flex min-h-list-row flex-col justify-center rounded-lg text-row keys:has-[button:focus-visible]:ring-2 keys:has-[button:focus-visible]:ring-ring",
        isChosen ? "chosen-row" : "hover:bg-accent",
      )}
    >
      {/* All of the row chooses it, but for the way to its chat, or its Workspace. */}
      <button
        type="button"
        aria-current={isChosen}
        onClick={choose}
        className={cn(
          "flex w-full items-baseline gap-3 px-2 pt-2 text-start outline-none after:absolute after:inset-0",
          from ? "pb-0" : "pb-2",
        )}
      >
        <span className={cn("shrink-0 tabular-nums", whenWidth)}>{when}</span>
        <span className="min-w-0 flex-1">
          {authorInWords(version)}
          {isNow && <span className="text-muted-foreground">{t("pages.history.asItIsNow")}</span>}
          {[reason, ...didInWords(version)].map(
            (line) =>
              line && (
                <span key={line} className="block wrap-anywhere text-muted-foreground">
                  {line}
                </span>
              ),
          )}
        </span>
      </button>
      {from && (
        <p className="flex gap-3 px-2 pb-2 touch:pb-0">
          <span aria-hidden className={cn("shrink-0", whenWidth)} />
          <Link
            {...from.link}
            className="relative z-10 min-w-0 rounded-sm wrap-anywhere text-muted-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:py-3"
          >
            <from.Sign aria-hidden className="mr-1 inline size-3.5 align-[-0.15em]" />
            {from.title}
          </Link>
        </p>
      )}
    </li>
  );
}

/** The Versions by day, the newest first, and in one group those of which only one a day is left. */
function byDay(versions: readonly PageVersion[], now: number) {
  const since = keptWholeSince(now);
  const days: { title: string; versions: PageVersion[]; older: boolean }[] = [];
  for (const version of versions) {
    const older = version.at < since;
    const title = older ? t("pages.history.older") : capitalized(dayInWords(version.at, now));
    const last = days.at(-1);
    if (last?.title === title) last.versions.push(version);
    else days.push({ title, versions: [version], older });
  }
  return days;
}
