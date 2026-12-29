// A Page, open: its title and its text, both typed where they stand and kept
// by themselves. `PageSync` keeps this window's copy the same as the server's;
// what changes elsewhere shows as it happens. Its history opens beside it, or a chat
// about it. A Database has its rows in the text's place, and a row its Properties under
// the title; then come the Workspaces started from it.

import { directlyIn, pageTitle, type Page, type PageSnapshot } from "@loom/contract";
import type { PageSync, StoppedBecause, Unsent } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useBackups } from "../backups/backups-query.ts";
import { AskClaudeToggle } from "../chats/ask-claude-toggle.tsx";
import { SideChat } from "../chats/side-chat.tsx";
import { DatabaseRows } from "../databases/database-rows.tsx";
import { MakeItADatabase } from "../databases/make-it-a-database.tsx";
import { RowProperties, usePropertiesKnown } from "../databases/row-properties.tsx";
import { toNewRow } from "../databases/new-row-button.tsx";
import { useShownPassage } from "../palette/passage-to-show.ts";
import { useProjects } from "../projects/projects-query.ts";
import { Note } from "../shell/note.tsx";
import type { PageSearch } from "../search.ts";
import { Gone } from "../shell/nothing-here.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { step } from "../shell/trail.ts";
import { InTheTrash } from "../trash/in-the-trash.tsx";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { StartWorkspaceButton } from "../workspaces/start-from-page.tsx";
import { ClaudeIsEditing } from "./claude-is-editing.tsx";
import { OldVersion } from "./old-version.tsx";
import { AskClaude, usePageChat } from "./page-chat.ts";
import { PageEnd } from "./page-end.tsx";
import { PageHeadIcon } from "./page-head-icon.tsx";
import { PageHistory } from "./page-history.tsx";
import { FindInPage } from "./page-find.tsx";
import { PageMenu, useClosedWorkspaceOf } from "./page-menu.tsx";
import { PageServerContext } from "./page-server.ts";
import { PageText, type PageTextHandle } from "./page-text.tsx";
import { PageTitle } from "./page-title.tsx";
import { PageWorkspaces } from "./page-workspaces.tsx";
import { movePageTo, showIcon, usePages, whereToStart } from "./pages-query.ts";
import { ReloadNote } from "./reload-note.tsx";
import { StartFrom, TemplateLine } from "./templates.tsx";
import { openCopy } from "./unsent.ts";
import { useUnsent } from "./unsent-store.ts";
import { UnsentWords } from "./unsent-words.tsx";
import { WithSide } from "./with-side.tsx";

export function OpenPage({ pageId, history, view, chat }: { pageId: string } & PageSearch) {
  const projects = useProjects();
  const pages = usePages();
  const trash = useTrash();
  const page = pages?.find(({ id }) => id === pageId);
  const [wasOpen, setWasOpen] = useState(false);
  if (page && !wasOpen) setWasOpen(true);
  if (!projects || !pages) return <Note busy>Loading the Page…</Note>;
  if (!page) {
    if (!trash) return <Note busy>Loading the Page…</Note>;
    const entry = entryOfPage(trash, pageId);
    if (entry) return <InTheTrash entry={entry} pageId={pageId} wasOpen={wasOpen} />;
  }
  if (!page || !projects.some(({ id }) => id === page.projectId)) {
    return <GonePage pageId={pageId} />;
  }
  return <WithWhatIsBeside page={page} history={history} view={view} chat={chat} />;
}

/** A Page that isn't in Loom any more. What was typed in it and not sent still knows its name. */
function GonePage({ pageId }: { pageId: string }) {
  const kept = useUnsent(({ undelivered }) =>
    Object.values(undelivered).find((each) => each.pageId === pageId),
  );
  const restoredAt = useBackups()?.restoredAt ?? null;
  if (!kept) return <Gone note={noLongerHere} />;
  return (
    <Gone title={pageTitle({ title: kept.called })} note={whyGone(kept.unsent, restoredAt)}>
      <UnsentWords pageId={pageId} />
    </Gone>
  );
}

const noLongerHere = "This Page is no longer in Loom.";

/** Why it isn't here, by when Loom last went back to a backup: before it was written on, or since. */
function whyGone(unsent: Unsent, restoredAt: number | null): string {
  if (unsent.restoredAt === restoredAt || restoredAt === null) {
    return "This Page was deleted for good.";
  }
  // An older build didn't say.
  if (unsent.restoredAt === undefined) return noLongerHere;
  return "Loom has gone back to a backup since, and no longer has this Page.";
}

/** The Page, and beside it its history or a chat, once one is open, or an old Version over it. */
function WithWhatIsBeside({ page, history, view, chat }: { page: Page } & PageSearch) {
  const wide = useWideScreen();
  const asking = usePageChat(page);
  const chatShows = chat !== undefined && history === undefined;
  const version = typeof history === "number" ? history : undefined;
  return (
    <WithSide
      over={version !== undefined && <OldVersion key={version} page={page} versionId={version} />}
      // On a phone the list is a step of its own, before the Version.
      side={
        history === undefined
          ? chatShows && (
              <SideChat
                checkout={asking.checkout}
                chat={chat}
                startNew={asking.askInNew}
                started={asking.show}
                close={asking.close}
              />
            )
          : (wide || !version) && <PageHistory page={page} chosen={version} />
      }
    >
      <TopBarEnd>
        <ClaudeIsEditing pageId={page.id} />
        {version === undefined && <StartWorkspaceButton page={page} />}
        <AskClaudeToggle shown={chatShows} ask={() => asking.ask()} close={asking.close} />
      </TopBarEnd>
      <TopBarEnd corner>
        <PageMenu page={page} historyShows={history !== undefined} />
      </TopBarEnd>
      <FindInPage pageId={page.id}>
        <AskClaude value={asking.ask}>
          {/* It starts anew as it becomes a Database, or none again: another thing to write in. */}
          <Writing key={String(page.database)} page={page} view={view} />
        </AskClaude>
      </FindInPage>
    </WithSide>
  );
}

/** This window's copy: again when it had to be taken anew. */
interface Copy {
  sync: PageSync;
  page: PageSnapshot;
  taken: number;
}

function Writing({ page, view }: { page: Page } & Pick<PageSearch, "view">) {
  const serverOf = useContext(PageServerContext);
  const queryClient = useQueryClient();
  const [sync, setSync] = useState<PageSync | null>(null);
  const [copy, setCopy] = useState<Copy | null>(null);
  const [title, setTitle] = useState(page.title);
  /** The icon picked here, until the server has it. */
  const [picked, setPicked] = useState<{ icon: string | null } | null>(null);
  const [stopped, setStopped] = useState<StoppedBecause | null>(null);
  // What can't be kept isn't taken.
  const noRoom = useUnsent(({ trouble }) => trouble?.why === "full");
  const readOnly = stopped !== null || noRoom;
  const titleField = useRef<HTMLTextAreaElement>(null);
  const text = useRef<PageTextHandle>(null);

  useEffect(() => {
    const made = openCopy(page.id, serverOf(page.id), {
      opened: (opened) => {
        setTitle(opened.title);
        setCopy((before) => ({ sync: made, page: opened, taken: (before?.taken ?? 0) + 1 }));
      },
      titled: setTitle,
      iconSent: (icon) => {
        // The list may have come without it meanwhile.
        showIcon(queryClient, page.id, icon);
        setPicked(null);
      },
      stopped: setStopped,
    });
    setSync(made);
    return () => made.close();
  }, [page.id, serverOf, queryClient]);

  // A new Page starts at its title.
  const isNew = copy?.taken === 1 && copy.page.title === "" && isEmpty(copy.page);
  useEffect(() => {
    if (isNew) titleField.current?.focus();
  }, [isNew]);
  // One made with a name, at its text, or at a Database's New.
  const known = usePropertiesKnown(page);
  const [opened, setOpened] = useState(false);
  const [startsAtNew, setStartsAtNew] = useState(false);
  if (copy && known && !opened) setOpened(true);
  useEffect(() => {
    if (!opened) return;
    const start = whereToStart(page.id);
    if (start === "text") text.current?.enter();
    if (start === "text" && page.database) setStartsAtNew(true);
    // Made from a Template it isn't empty, and has no title all the same.
    if (start === "title") titleField.current?.focus();
  }, [opened, page.id, page.database]);

  const closed = useClosedWorkspaceOf(page) !== undefined;
  const article = useRef<HTMLElement>(null);
  const drawn = useCallback(() => article.current?.querySelector(".page-text") ?? null, []);
  useShownPassage(step.page(page.id), opened, drawn);

  const toTitle = useCallback(() => {
    const field = titleField.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  return (
    <article
      ref={article}
      aria-busy={!opened && stopped === null}
      className={cn(
        "mx-auto flex w-full flex-col gap-4 px-4 pt-6 sm:px-14 sm:pt-10",
        // A Database has more to lay out than a column of text.
        page.database ? "max-w-288" : "max-w-200",
      )}
    >
      <UnsentWords pageId={page.id} />
      {stopped && <ReloadNote>{whyStopped[stopped]}</ReloadNote>}
      <InAClosedWorkspace page={page} />
      <TemplateLine page={page} />
      <PageHeadIcon
        icon={picked ? picked.icon : page.icon}
        database={page.database}
        onPick={(icon) => {
          setPicked({ icon });
          showIcon(queryClient, page.id, icon);
          sync?.pickIcon(icon);
        }}
      />
      <PageTitle
        title={title}
        field={titleField}
        readOnly={readOnly}
        onType={(typed) => {
          setTitle(typed);
          sync?.retitle(typed);
        }}
        onLeave={() => (page.database ? toNewRow() : text.current?.enter())}
      />
      <RowProperties page={page} />
      <PageWorkspaces page={page} />
      {page.database && (
        <DatabaseRows page={page} viewId={view} mayAdd={!closed} startsAtNew={startsAtNew} />
      )}
      {opened && copy && !page.database && (
        <PageText
          key={copy.taken}
          ref={text}
          page={copy.page}
          pageId={page.id}
          sync={copy.sync}
          readOnly={readOnly}
          onLeave={toTitle}
          offers={!closed && <MakeItADatabase page={page} />}
          startFrom={
            !closed && (
              <StartFrom
                page={page}
                starts={() => text.current?.askedFor(true)}
                started={(done) => {
                  if (!done) text.current?.askedFor(false);
                  else if (title === "") toTitle();
                  else text.current?.enter();
                }}
              />
            )
          }
        />
      )}
      {opened && <PageEnd page={page} />}
    </article>
  );
}

/** A closed Workspace keeps its Pages, but has no row to find them by. */
function InAClosedWorkspace({ page }: { page: Page }) {
  const queryClient = useQueryClient();
  const project = useProjects()?.find(({ id }) => id === page.projectId);
  const workspace = useClosedWorkspaceOf(page);
  if (!workspace || !project) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-card p-3">
      <p className="min-w-0 flex-1 basis-56 text-row wrap-anywhere">
        This Page is in “{workspace.title}”, a Workspace that is closed.
      </p>
      <Button
        variant="outline"
        className="max-w-full"
        onClick={() => void movePageTo(queryClient, page.id, { in: directlyIn(project.id) })}
      >
        <span className="truncate">Move to {project.name}</span>
      </Button>
    </div>
  );
}

/** Whether the Page has only its one empty line. */
function isEmpty({ doc }: PageSnapshot): boolean {
  const blocks = doc["content"] as { type: string; content?: unknown[] }[] | undefined;
  return blocks?.length === 1 && blocks[0]!.type === "paragraph" && !blocks[0]!.content?.length;
}

const whyStopped: Record<StoppedBecause, string> = {
  outdated: "A newer Loom wrote on this Page. Reload to go on.",
  refused: "Loom couldn't keep what you changed here last. Copy the words you need, then reload.",
  gone: "This Page was deleted for good, so what you changed last wasn't sent.",
};
