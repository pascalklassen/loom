// A View of a Database in a Page's text. Its rows are the Database's, and all else is
// this block's own: how it is set up is kept in the text, where Undo and the Page's
// Versions have it. Under its name it is the View that a Database's own page draws.
//
// Only its name, its rows and its controls answer a press. It is held by the grip, by
// Esc from within it, or by the caret, which stops at it; from there Tab goes into it.

import { pageTitle, type Page, type TrashEntry, type ViewPatch } from "@loom/contract";
import { viewInALine, withColumn } from "@loom/databases";
import { viewIn, type ViewAttrs } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { NodeViewWrapper, useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import { use, useRef, useState, type ReactNode } from "react";
import { useDatabase, useToday } from "../databases/database-query.ts";
import { OnlyToRead } from "../databases/only-to-read.ts";
import type { ViewChange } from "../databases/view-changes.ts";
import { ViewFrame } from "../databases/view-frame.tsx";
import { notText } from "../find/drawn-text.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { pageLink } from "../shell/links.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { restoreAndSay, useRestoring } from "../trash/deleting.ts";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { entryTitle } from "../trash/trash-words.ts";
import { useAfter } from "../use-after.ts";
import { blockAt, canMove, MarkedBlocks, moveBy, remove, type Held } from "./blocks.ts";
import { PageIcon } from "./page-icon.tsx";
import { useClosedWorkspaceOf } from "./page-menu.tsx";
import { usePages } from "./pages-query.ts";
import { TextOf } from "./text-of.ts";

const platform = detectPlatform();

/** What is held where a View stands at `at`: itself, or the whole item of a list it is in. */
function heldAt(doc: Node, at: number): Held {
  const from = blockAt(doc, at)!;
  return { from, to: from + doc.nodeAt(from)!.nodeSize };
}

/** Marks the block's first line, which the grip stands beside. */
const firstLine = { "data-first-line": "" };

/** Its Database, in the Trash too. Until both lists are there, nothing says that it is gone. */
function viewedDatabase(
  id: string,
  pages: readonly Page[] | undefined,
  trash: readonly TrashEntry[] | undefined,
): { page: Page | undefined; deleted: boolean } {
  const page = pages?.find((each) => each.id === id);
  if (page) return { page, deleted: false };
  const removed = trash?.flatMap((entry) => entry.pages).find((each) => each.id === id);
  return { page: removed, deleted: pages !== undefined && trash !== undefined };
}

export function ViewBlockView({ editor, node, getPos, decorations }: ReactNodeViewProps) {
  const view = viewIn(node)!;
  const linked = viewedDatabase(view.database, usePages(), useTrash());
  const inPage = use(TextOf) !== null;
  /** During a press that takes the focus from the text for nothing. */
  const takesFocus = useRef(false);
  // What a change took away isn't there to be used, and in a chat there is no room for it.
  const isGone = decorations.some(
    ({ spec, type }) => (type.attrs ?? spec)["data-change"] === "removed",
  );
  return (
    <NodeViewWrapper
      // Takes what a press gives to the nearest that can have it, or that would be the text.
      tabIndex={-1}
      contentEditable={false}
      // Whoever writes goes on writing after a press where there is nothing to press.
      onMouseDown={(event: React.MouseEvent<HTMLElement>) => {
        const isAt = (what: string) => (event.target as Element).closest(what) !== null;
        if (!editor.view.hasFocus() || isAt("a, button, input, textarea")) return;
        if (!isAt("[draggable=true]")) return event.preventDefault();
        // Stopping this press would stop a drag too, so the focus it is about to take goes back.
        takesFocus.current = true;
        setTimeout(() => (takesFocus.current = false));
      }}
      onFocus={() => {
        if (takesFocus.current) editor.view.focus();
      }}
      onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key !== "Escape" || event.defaultPrevented || !editor.isEditable) return;
        // A menu or a panel of it is over the page, and shuts by itself.
        if (!event.currentTarget.contains(event.target as Element)) return;
        event.preventDefault();
        event.stopPropagation();
        const at = getPos();
        if (at === undefined) return;
        const { state, dispatch } = editor.view;
        dispatch(state.tr.setSelection(new MarkedBlocks(state.doc, heldAt(state.doc, at).from)));
        editor.view.focus();
      }}
    >
      {!linked.page || linked.deleted ? (
        <Deleted id={view.database} known={linked.deleted} canRestore={inPage} />
      ) : isGone || !inPage ? (
        <InWords database={linked.page} view={view} />
      ) : (
        <Shown editor={editor} getPos={getPos} database={linked.page} view={view} />
      )}
    </NodeViewWrapper>
  );
}

/** The Database's name, the way to its page. */
const Name = ({ database }: { database: Page }) => (
  <Link
    {...firstLine}
    {...pageLink(database)}
    draggable={false}
    className="-mx-1.5 flex min-h-8 max-w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-md px-1.5 text-base font-semibold text-strong outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0"
  >
    <PageIcon icon={database.icon} database />
    <span className="truncate">{pageTitle(database)}</span>
  </Link>
);

const Said = ({ children }: { children: ReactNode }) => (
  <p {...notText} className="text-xs text-muted-foreground">
    {children}
  </p>
);

/** What it is called and how it is set up, without its rows. */
function InWords({ database, view }: { database: Page; view: ViewAttrs }) {
  const setup = useDatabase(database.id)?.setup;
  return (
    <div className="flex flex-col items-start gap-0.5">
      <Name database={database} />
      {setup && <Said>{viewInALine(setup, view)}</Said>}
    </div>
  );
}

/** Its Database is gone. Once that is restored the View is as it was. */
function Deleted({
  id,
  known,
  canRestore,
}: {
  id: string;
  /** Whether it is known to be deleted; until then nothing is said. */
  known: boolean;
  canRestore: boolean;
}) {
  const queryClient = useQueryClient();
  const entry = entryOfPage(useTrash(), id);
  const restoring = useRestoring(entry?.id ?? "");
  const page = entry?.pages.find((each) => each.id === id);
  const editable = !use(OnlyToRead);
  if (!known) return <div aria-busy className="h-8" />;
  return (
    <div
      {...firstLine}
      className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-card py-2 pr-2 pl-3"
    >
      <p {...notText} className="min-w-0 wrap-anywhere text-muted-foreground">
        {page
          ? `This View's Database, “${pageTitle(page)}”, was deleted.`
          : "This View's Database was deleted."}
      </p>
      {entry && canRestore && editable && (
        <Button
          variant="outline"
          size="sm"
          disabled={restoring}
          onClick={() => void restoreAndSay(queryClient, entry.id)}
        >
          Restore{entry.id !== id && ` “${entryTitle(entry)}”`}
        </Button>
      )}
    </div>
  );
}

function Shown({
  editor,
  getPos,
  database: page,
  view: { database: _id, ...settings },
}: Pick<ReactNodeViewProps, "editor" | "getPos"> & { database: Page; view: ViewAttrs }) {
  const database = useDatabase(page.id);
  const today = useToday();
  const slow = useAfter(true, 200);
  const pageId = use(TextOf)!;
  const here = usePages()?.find(({ id }) => id === pageId);
  const closed = useClosedWorkspaceOf(page) !== undefined;
  const { editable, nth, up, down } = useEditorState({
    editor,
    selector: ({ editor: { isEditable, state } }) => {
      const at = getPos();
      const blocks = at === undefined ? null : heldAt(state.doc, at);
      return {
        editable: isEditable,
        nth: at === undefined ? 0 : viewsBefore(state.doc, at, page.id),
        up: blocks !== null && canMove(state.doc, blocks, -1),
        down: blocks !== null && canMove(state.doc, blocks, 1),
      };
    },
  });
  // A row made in a Template would be a real one, unless its Database is copied along too.
  const mayAdd = !closed && (here?.template === undefined || here.template === page.template);
  /** What is folded or picked where nothing is kept, for as long as it shows. */
  const [asRead, setAsRead] = useState<ViewPatch>({});
  if (!database || !today || !here) {
    return (
      <div aria-busy className="flex flex-col gap-1">
        <Name database={page} />
        <div className="h-16">{slow && <Said>Loading the rows…</Said>}</div>
      </div>
    );
  }

  const act = (doIt: (tr: Transaction, blocks: Held) => unknown) => {
    const at = getPos();
    if (at === undefined || editor.view.isDestroyed) return;
    const { tr } = editor.view.state;
    doIt(tr, { from: at, to: at + 1 });
    if (tr.docChanged) editor.view.dispatch(closeHistory(tr));
  };
  /** A setting each, so that what somebody else sets meanwhile stays. */
  const change = (to: ViewChange) =>
    act((tr, { from }) => {
      const patch = patchOf(viewIn(tr.doc.nodeAt(from)!)!, to);
      for (const [name, value] of Object.entries(patch)) tr.setNodeAttribute(from, name, value);
    });
  const move = (by: -1 | 1) => {
    const at = getPos();
    if (at === undefined) return;
    const { state } = editor.view;
    const moved = heldAt(state.doc, at);
    // Where it will be is where a mark on it goes, which nobody sees.
    const tried = state.tr.setSelection(new MarkedBlocks(state.doc, moved.from));
    moveBy(tried, moved, by);
    act((tr) => moveBy(tr, moved, by));
    // It is drawn anew there, and what was pressed is gone.
    requestAnimationFrame(() => {
      const drawn = editor.view.nodeDOM(tried.selection.from) as HTMLElement | null;
      drawn?.querySelector<HTMLElement>("[data-view-more]")?.focus();
    });
  };
  const items: TreeMenuItem[] = [
    {
      label: "Move up",
      separated: true,
      keys: formatChord("Alt+ArrowUp", platform),
      withheld: up ? null : "It's at the top.",
      run: () => move(-1),
    },
    {
      label: "Move down",
      keys: formatChord("Alt+ArrowDown", platform),
      withheld: down ? null : "It's at the bottom.",
      run: () => move(1),
    },
    {
      label: "Remove from this Page",
      separated: true,
      run: () => {
        act(remove);
        // Under a thumb that would bring up the keyboard.
        if (!touchSized()) editor.view.focus();
      },
    },
  ];
  const view = {
    ...settings,
    ...(editable ? {} : asRead),
    // Which one of those of this Database it is: this window remembers by it what shows.
    id: `${pageId} ${page.id} ${nth}${editable ? "" : " read"}`,
    // By it a screen reader tells those of one Database apart.
    name: pageTitle(page) + (nth > 0 ? ` ${nth + 1}` : ""),
    position: 0,
  };
  return (
    <OnlyToRead value={!editable}>
      <ViewFrame
        page={page}
        database={database}
        view={view}
        change={editable ? change : (to) => setAsRead((now) => ({ ...now, ...patchOf(view, to) }))}
        today={today}
        mayAdd={mayAdd && editable}
        inPage={{
          page: here,
          name: (
            <div className="flex min-w-0 flex-col items-start">
              <Name database={page} />
              {!editable && <Said>{viewInALine(database.setup, view)}</Said>}
            </div>
          ),
          items,
        }}
      />
    </OnlyToRead>
  );
}

/** The settings a change gives: of a View's columns, which change one at a time, those that are others then. */
function patchOf(
  now: Pick<ViewAttrs, "shown" | "widths" | "totals">,
  { column, ...patch }: ViewChange,
): ViewPatch {
  if (!column) return patch;
  const { shown, widths, totals } = withColumn(now, column);
  return {
    ...patch,
    ...(shown === now.shown ? {} : { shown }),
    ...(widths === now.widths ? {} : { widths }),
    ...(totals === now.totals ? {} : { totals }),
  };
}

/** How many Views of this Database stand above this one. */
function viewsBefore(doc: Node, at: number, database: string): number {
  let count = 0;
  doc.nodesBetween(0, at, (node, pos) => {
    if (pos < at && viewIn(node)?.database === database) count += 1;
    return !node.isTextblock;
  });
  return count;
}
