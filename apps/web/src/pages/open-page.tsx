// A Page, open: its title and its text, both typed where they stand and kept
// by themselves. `PageSync` keeps this window's copy the same as the server's;
// what changes elsewhere shows as it happens. Its history opens beside it, or a chat
// about it, or a row of a list on it, which can also open over it in the center. A Database has its rows in the text's place, and a row its Properties under
// the title; then come the Workspaces started from it.

import { directlyIn, type Page, type PageSnapshot } from "@loom/contract";
import { t } from "@loom/language";
import { blockCode, type PageSync, type StoppedBecause } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { BlockOnItsPage } from "../blocks/block-on-its-page.tsx";
import { AskClaudeToggle } from "../chats/ask-claude-toggle.tsx";
import { SideChat } from "../chats/side-chat.tsx";
import { DatabaseRows } from "../databases/database-rows.tsx";
import { MakeItADatabase } from "../databases/make-it-a-database.tsx";
import { RowBeside } from "../databases/row-beside.tsx";
import { RowProperties, usePropertiesKnown } from "../databases/row-properties.tsx";
import {
  openRow,
  RowsBeside,
  type BesideOpening,
  type PlaceBeside,
} from "../databases/rows-beside.ts";
import { useGoesAsItCame } from "../databases/new-rows.ts";
import { toNewRow } from "../databases/new-row-button.tsx";
import { useShownPassage } from "../palette/passage-to-show.ts";
import { PrintedPage } from "../print/printed-page.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { Center } from "../shell/center-place.tsx";
import { Note } from "../shell/note.tsx";
import type { PageSearch } from "../search.ts";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { step } from "../shell/trail.ts";
import { InTheTrash } from "../trash/in-the-trash.tsx";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { StartWorkspaceButton } from "../workspaces/start-from-page.tsx";
import { ClaudeIsEditing } from "./claude-is-editing.tsx";
import { GonePage } from "./gone-page.tsx";
import { OldVersion } from "./old-version.tsx";
import { AskClaude, usePageChat } from "./page-chat.ts";
import { usePageCover } from "./page-cover.tsx";
import { PageEnd } from "./page-end.tsx";
import { PageHeadIcon } from "./page-head-icon.tsx";
import { PageHistory } from "./page-history.tsx";
import { FindInPage } from "./page-find.tsx";
import { InItsLook } from "./page-look.tsx";
import { LockedSign } from "./page-lock.tsx";
import { PageMenu, useClosedWorkspaceOf } from "./page-menu.tsx";
import { MadeByItself } from "../repeats/repeat-lines.tsx";
import { OutlineLines } from "./outline-lines.tsx";
import { PageServerContext } from "./page-server.ts";
import { PageText, type PageTextHandle } from "./page-text.tsx";
import { PageTitle } from "./page-title.tsx";
import { pageWidest, pageWidth } from "./page-width.ts";
import { isAhead } from "./pages-ahead.ts";
import { PageWorkspaces } from "./page-workspaces.tsx";
import { movePageTo } from "./page-changes.ts";
import { showIcon, usePages, whereToStart } from "./pages-query.ts";
import { ReloadNote } from "./reload-note.tsx";
import { StartFrom, TemplateLine } from "./templates.tsx";
import { openCopy } from "./unsent.ts";
import { useUnsent } from "./unsent-store.ts";
import { UnsentWords } from "./unsent-words.tsx";
import { WithSide } from "./with-side.tsx";

export function OpenPage({ pageId, ...search }: { pageId: string } & PageSearch) {
  const projects = useProjects();
  const pages = usePages();
  const trash = useTrash();
  const page = pages?.find(({ id }) => id === pageId);
  const [wasOpen, setWasOpen] = useState(false);
  if (page && !wasOpen) setWasOpen(true);
  if (!projects || !pages) return <Note busy>{t("pages.loading")}</Note>;
  if (!page) {
    if (!trash) return <Note busy>{t("pages.loading")}</Note>;
    const entry = entryOfPage(trash, pageId);
    if (entry) return <InTheTrash entry={entry} pageId={pageId} wasOpen={wasOpen} />;
  }
  if (!page || !projects.some(({ id }) => id === page.projectId)) {
    return <GonePage pageId={pageId} />;
  }
  return <WithWhatIsBeside page={page} {...search} />;
}

/**
 * The Page, and beside it its history, a row of a list on it or a chat, once one is open, or
 * an old Version over it.
 */
function WithWhatIsBeside({
  page,
  history,
  view,
  chat,
  row: rowId,
  rowIn,
}: { page: Page } & PageSearch) {
  const wide = useWideScreen();
  const asking = usePageChat(page);
  const [showsCode, setShowsCode] = useState(false);
  const rows = usePages();
  // One in the Trash shows again once it is back.
  const row =
    history === undefined ? rows?.find(({ id }) => id === rowId && id !== page.id) : undefined;
  /** A phone has no room around it: it covers the Page there as one beside it does. */
  const centered = row !== undefined && wide && rowIn === "center";
  const chatShows = chat !== undefined && history === undefined && !row;
  const router = useRouter();
  const shown = row?.id;
  const beside = useMemo(
    (): PlaceBeside => ({
      shown,
      open: (id, viewId, opens) => openRow(router, page, id, viewId, opens),
    }),
    [router, page, shown],
  );
  const version = typeof history === "number" ? history : undefined;
  return (
    <WithSide
      widest={pageWidest(page)}
      over={version !== undefined && <OldVersion key={version} page={page} versionId={version} />}
      // On a phone the list is a step of its own, before the Version.
      side={
        row
          ? !centered && <RowInCard page={page} row={row} opens="side" />
          : history === undefined
            ? chatShows && (
                <SideChat
                  checkout={asking.checkout}
                  chat={chat}
                  turnTo={asking.turnTo}
                  started={asking.show}
                  close={asking.close}
                />
              )
            : (wide || !version) && <PageHistory page={page} chosen={version} />
      }
    >
      <TopBarEnd>
        <ClaudeIsEditing pageId={page.id} />
        {wide && <LockedSign page={page} />}
        {version === undefined && <StartWorkspaceButton page={page} />}
        {/* On a phone a row over the list has its own. */}
        {(wide || !row) && (
          <AskClaudeToggle shown={chatShows} ask={() => asking.ask()} close={asking.close} />
        )}
      </TopBarEnd>
      <TopBarEnd corner>
        <PageMenu
          page={page}
          historyShows={history !== undefined}
          coversEnd={chatShows || (row !== undefined && !centered)}
          code={page.block && { shows: showsCode, show: setShowsCode }}
        />
      </TopBarEnd>
      <FindInPage pageId={page.id}>
        {!chatShows && (!row || centered) && <OutlineLines pageId={page.id} />}
        <AskClaude value={asking.ask}>
          <RowsBeside value={beside}>
            {/* It starts anew as it becomes a Database, or none again: another thing to write in. */}
            <Writing
              key={String(page.database)}
              page={page}
              view={view}
              showsCode={showsCode}
              showCode={setShowsCode}
              saysLocked={!wide}
            />
          </RowsBeside>
        </AskClaude>
      </FindInPage>
      {centered && (
        <Center>
          <RowInCard page={page} row={row} opens="center" />
        </Center>
      )}
    </WithSide>
  );
}

/**
 * A row beside its list, or over it. A chat about it, and its history, stand beside its own page, and
 * closing them leads back here.
 */
function RowInCard({ page, row, opens }: { page: Page; row: Page; opens: BesideOpening }) {
  const asking = usePageChat(row);
  /** The Custom block whose code shows. */
  const [codeOf, setCodeOf] = useState<string | null>(null);
  const showsCode = codeOf === row.id;
  const showCode = (shows: boolean) => setCodeOf(shows ? row.id : null);
  return (
    <RowBeside
      page={page}
      row={row}
      opens={opens}
      ask={() => asking.ask()}
      menu={
        <PageMenu
          page={row}
          isBeside
          coversEnd
          code={row.block && { shows: showsCode, show: showCode }}
        />
      }
    >
      {/* Each row starts anew, as a Page does. */}
      <FindInPage key={row.id} pageId={row.id}>
        <AskClaude value={asking.ask}>
          <Writing
            key={String(row.database)}
            page={row}
            view={undefined}
            showsCode={showsCode}
            showCode={showCode}
            saysLocked
          />
        </AskClaude>
      </FindInPage>
    </RowBeside>
  );
}

/** This window's copy: again when it had to be taken anew. */
interface Copy {
  sync: PageSync;
  page: PageSnapshot;
  taken: number;
}

function Writing({
  page,
  view,
  showsCode,
  showCode,
  saysLocked,
}: {
  page: Page;
  /** Its bar has no room to say that it is locked. */
  saysLocked: boolean;
  /** Of a Custom block: its text, with its code, in place of what that draws. */
  showsCode: boolean;
  showCode: (shows: boolean) => void;
} & Pick<PageSearch, "view">) {
  const serverOf = useContext(PageServerContext);
  const queryClient = useQueryClient();
  const [sync, setSync] = useState<PageSync | null>(null);
  const copyOpen = useRef<PageSync>(null);
  const [copy, setCopy] = useState<Copy | null>(null);
  const [title, setTitle] = useState(page.title);
  /** The icon picked here, until the server has it. */
  const [picked, setPicked] = useState<{ icon: string | null } | null>(null);
  const icon = picked ? picked.icon : page.icon;
  const [stopped, setStopped] = useState<StoppedBecause | null>(null);
  // What can't be kept isn't taken.
  const noRoom = useUnsent(({ trouble }) => trouble?.why === "full");
  const stands = stopped !== null || noRoom;
  const readOnly = stands || page.locked === true;
  const titleField = useRef<HTMLTextAreaElement>(null);
  const text = useRef<PageTextHandle>(null);
  useGoesAsItCame(page.id);
  /** Of a Custom block; undefined until its text is here. */
  const [code, setCode] = useState<string | null>();

  // Before the first paint: the text that was fetched ahead (pages-ahead.ts) comes with it then,
  // and the Page never shows as a title alone.
  useLayoutEffect(() => {
    const wasAhead = isAhead(page.id);
    const made = openCopy(page.id, serverOf(page.id), {
      opened: (opened) => {
        const show = () => {
          setTitle(opened.title);
          setCopy((before) => ({ sync: made, page: opened, taken: (before?.taken ?? 0) + 1 }));
        };
        if (wasAhead) flushSync(show);
        else show();
      },
      titled: setTitle,
      iconSent: (sent) => {
        // The list may have come without it meanwhile.
        showIcon(queryClient, page.id, sent);
        setPicked(null);
      },
      stopped: setStopped,
    });
    setSync(made);
    copyOpen.current = made;
  }, [page.id, serverOf, queryClient]);
  // Not until all in the Page has gone: a field hands over what was typed last as it goes.
  useEffect(() => {
    const made = copyOpen.current;
    return () => made?.close();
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

  const cover = usePageCover(page);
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
    <InItsLook style={page.style}>
      {cover.strip}
      <article
        ref={article}
        aria-busy={!opened && stopped === null}
        className={cn(
          "mx-auto flex w-full flex-col gap-4 px-4 sm:px-14",
          // A card has its own bar right over it.
          page.style?.cover ? "pt-4" : "pt-6 sm:pt-10 in-data-side-place:pt-2",
          pageWidth(page),
        )}
      >
        <UnsentWords pageId={page.id} />
        {stopped && <ReloadNote>{t(`pages.stopped.${stopped}`)}</ReloadNote>}
        <InAClosedWorkspace page={page} />
        <TemplateLine
          page={page}
          title={title}
          titleField={titleField}
          readOnly={closed || page.locked === true}
        />
        <MadeByItself page={page} />
        <div
          className={cn(
            "group/head flex flex-col gap-4",
            // One that was picked overlaps the cover's lower edge, unless a line stands between them.
            page.style?.cover && icon !== null && "relative first:-mt-12",
          )}
        >
          <div className="flex items-center gap-2">
            <PageHeadIcon
              icon={icon}
              database={page.database}
              block={page.block}
              stays={page.locked === true}
              onPick={(next) => {
                setPicked({ icon: next });
                showIcon(queryClient, page.id, next);
                sync?.pickIcon(next);
              }}
            />
            {stopped === null && cover.add}
            {saysLocked && (
              <LockedSign
                page={page}
                onPicture={page.style?.cover !== undefined && icon !== null}
              />
            )}
          </div>
          <PageTitle
            title={title}
            field={titleField}
            readOnly={readOnly}
            onType={(typed) => {
              setTitle(typed);
              sync?.retitle(typed);
            }}
            onLeave={() => {
              if (page.database) toNewRow();
              else if (!page.block || showsCode) text.current?.enter();
            }}
          />
        </div>
        <RowProperties page={page} />
        <PageWorkspaces page={page} />
        {page.database && (
          <DatabaseRows page={page} viewId={view} mayAdd={!closed} startsAtNew={startsAtNew} />
        )}
        {page.block && !showsCode && code !== undefined && (
          <BlockOnItsPage page={page} code={code} showCode={() => showCode(true)} />
        )}
        {opened && copy && !page.database && (
          <PageText
            hidden={page.block && !showsCode}
            says={page.block && ((doc) => setCode(blockCode(doc)))}
            key={copy.taken}
            ref={text}
            page={copy.page}
            pageId={page.id}
            sync={copy.sync}
            readOnly={readOnly}
            locked={!stands && page.locked === true}
            onLeave={toTitle}
            offers={!closed && !page.block && <MakeItADatabase page={page} />}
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
        {opened && copy && (
          <PrintedPage
            page={page}
            title={title}
            icon={icon}
            text={() => text.current?.doc()}
            code={page.block && !showsCode ? code : undefined}
            view={view}
          />
        )}
      </article>
    </InItsLook>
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
        {t("pages.inClosedWorkspace", { workspace: workspace.title })}
      </p>
      <Button
        variant="outline"
        className="max-w-full"
        onClick={() => void movePageTo(queryClient, page.id, { in: directlyIn(project.id) })}
      >
        <span className="truncate">{t("pages.moveToProject", { project: project.name })}</span>
      </Button>
    </div>
  );
}

/** Whether the Page has only its one empty line. */
function isEmpty({ doc }: PageSnapshot): boolean {
  const blocks = doc["content"] as { type: string; content?: unknown[] }[] | undefined;
  return blocks?.length === 1 && blocks[0]!.type === "paragraph" && !blocks[0]!.content?.length;
}
