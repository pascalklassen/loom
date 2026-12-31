// What a View, a button for new rows and a Custom block share as blocks of a Page's text: each
// is about another Page, a Database or the one with the block's code, which may be gone, is
// moved and removed from its own menu, and keeps how it is set up in the text, where Undo and
// the Page's Versions have it.
//
// Only what can be pressed in one answers a press. It is held by the grip, by Esc from
// within it, or by the caret, which stops at it; from there Tab goes into it.

import { pageTitle, type Page, type TrashEntry } from "@loom/contract";
import { t } from "@loom/language";
import { aboutIn, cardColourOf, lookOf } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { NodeViewWrapper, useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import { use, type ReactNode } from "react";
import { OnlyToRead } from "../databases/only-to-read.ts";
import { notText } from "../find/drawn-text.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { pageLink } from "../shell/links.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { restoreAndSay, useRestoring } from "../trash/deleting.ts";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { entryTitle } from "../trash/trash-words.ts";
import { blockAt, canMove, MarkedBlocks, moveBy, remove, type Held } from "./blocks.ts";
import { NotForThisChat, useMayDraw } from "./may-draw.tsx";
import { InBoxes, type ColouredBox } from "./page-look.tsx";
import { PageIcon } from "./page-icon.tsx";
import { useClosedWorkspaceOf } from "./page-menu.tsx";
import { usePages } from "./pages-query.ts";
import { LockedText, TextOf } from "./text-of.ts";

const platform = detectPlatform();

/** What is held where such a block stands at `at`: itself, or the whole item of a list it is in. */
function heldAt(doc: Node, at: number): Held {
  const from = blockAt(doc, at)!;
  return { from, to: from + doc.nodeAt(from)!.nodeSize };
}

/** The boxes with colours of their own that the block at `at` stands in, the outermost first. */
function boxesAround(doc: Node, at: number): ColouredBox[] {
  const $at = doc.resolve(at);
  return Array.from({ length: $at.depth }, (_, above) => $at.node(above + 1)).flatMap(
    (node): ColouredBox[] => {
      const [look, card] = [lookOf(node), cardColourOf(node)];
      return look !== null ? [{ look }] : card !== null ? [{ card }] : [];
    },
  );
}

type What = "view" | "button" | "customBlock";

/** Marks the block's first line, which the grip stands beside. */
export const firstLine = { "data-first-line": "" };

/** Marks its "…", which has the focus again once the block was moved from there. */
export const blockMore = { "data-block-more": "" };

/** Its Database, in the Trash too. Until both lists are there, nothing says that it is gone. */
function databaseOfBlock(
  id: string,
  pages: readonly Page[] | undefined,
  trash: readonly TrashEntry[] | undefined,
): { page: Page | undefined; deleted: boolean } {
  const page = pages?.find((each) => each.id === id);
  if (page) return { page, deleted: false };
  const removed = trash?.flatMap((entry) => entry.pages).find((each) => each.id === id);
  return { page: removed, deleted: pages !== undefined && trash !== undefined };
}

/** The block, as `children` in the Page and as `inWords` where there is only room to say what it is. */
export function DatabaseBlock({
  block: { editor, node, getPos, decorations },
  what,
  hasRowsBeside = false,
  inWords,
  children,
}: {
  block: ReactNodeViewProps;
  what: What;
  /** Dots and ticks come at the left of its rows, for which page.css leaves room in columns. */
  hasRowsBeside?: boolean;
  inWords: (database: Page) => ReactNode;
  children: (database: Page) => ReactNode;
}) {
  const id = aboutIn(node)!;
  const linked = databaseOfBlock(id, usePages(), useTrash());
  const inPage = use(TextOf) !== null;
  const mayDraw = useMayDraw(id);
  const boxes = useEditorState({
    editor,
    selector: ({ editor: { state } }) => {
      const at = getPos();
      return at === undefined ? [] : boxesAround(state.doc, at);
    },
  });
  // What a change took away isn't there to be used, and in a chat there is no room for it.
  const isGone = decorations.some(
    ({ spec, type }) => (type.attrs ?? spec)["data-change"] === "removed",
  );
  return (
    <NodeViewWrapper
      // Takes what a press gives to the nearest that can have it, or that would be the text.
      tabIndex={-1}
      contentEditable={false}
      data-rows-beside={hasRowsBeside || undefined}
      // Whoever writes goes on writing after a press where there is nothing to press.
      onMouseDown={(event: React.MouseEvent<HTMLElement>) => {
        const isPressed = (event.target as Element).closest("a, button, input, textarea") !== null;
        if (!editor.view.hasFocus() || isPressed) return;
        event.preventDefault();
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
      {!mayDraw ? (
        <NotForThisChat />
      ) : !linked.page || linked.deleted ? (
        <Deleted id={id} what={what} known={linked.deleted} canRestore={inPage} />
      ) : isGone || !inPage ? (
        inWords(linked.page)
      ) : (
        <InBoxes boxes={boxes}>{children(linked.page)}</InBoxes>
      )}
    </NodeViewWrapper>
  );
}

/** The name of the Page it is about, the way there. */
export const DatabaseName = ({ database }: { database: Page }) => (
  <Link
    {...firstLine}
    {...pageLink(database)}
    draggable={false}
    className="-mx-1.5 flex min-h-8 max-w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-md px-1.5 text-base font-semibold text-strong outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0"
  >
    <PageIcon icon={database.icon} database={database.database} block={database.block} />
    <span className="truncate">{pageTitle(database)}</span>
  </Link>
);

/** What Loom says in a block, beside what the Page says. */
export const Said = ({ children }: { children: ReactNode }) => (
  <p {...notText} className="text-xs text-muted-foreground">
    {children}
  </p>
);

/** Its Database is gone. Once that is restored the block is as it was. */
function Deleted({
  id,
  what,
  known,
  canRestore,
}: {
  id: string;
  what: What;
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
          ? t(`pages.inText.${what}DeletedNamed`, { title: pageTitle(page) })
          : t(`pages.inText.${what}Deleted`)}
      </p>
      {entry && canRestore && editable && (
        <Button
          variant="outline"
          size="sm"
          disabled={restoring}
          onClick={() => void restoreAndSay(queryClient, entry.id)}
        >
          {entry.id === id
            ? t("trash.restore")
            : t("trash.restoreQuoted", { title: entryTitle(entry) })}
        </Button>
      )}
    </div>
  );
}

/**
 * Why its Database takes no new row from this Page; null when it does. A row made in a
 * Template would be a real one, unless its Database is copied along too.
 */
export function useWhyNoRows(database: Page): "closed" | "template" | null {
  const pageId = use(TextOf);
  const here = usePages()?.find(({ id }) => id === pageId);
  const closed = useClosedWorkspaceOf(database) !== undefined;
  if (closed) return "closed";
  return here?.template === undefined || here.template === database.template ? null : "template";
}

type InText = Pick<ReactNodeViewProps, "editor" | "getPos">;

/** What a change of the block goes through: one step of Undo each. */
export function changeBlock(
  { editor, getPos }: InText,
  doIt: (tr: Transaction, block: Held) => unknown,
): void {
  const at = getPos();
  if (at === undefined || editor.view.isDestroyed) return;
  const { tr } = editor.view.state;
  doIt(tr, { from: at, to: at + 1 });
  if (tr.docChanged) editor.view.dispatch(closeHistory(tr));
}

/**
 * Whether the text can be written in, whether what stands in it can be used, and the lines of
 * the block's "…" that are about its place there.
 */
export function useBlockPlace({ editor, getPos }: InText): {
  editable: boolean;
  usable: boolean;
  items: TreeMenuItem[];
} {
  const locked = use(LockedText);
  const { editable, up, down } = useEditorState({
    editor,
    selector: ({ editor: { isEditable, state } }) => {
      const at = getPos();
      const blocks = at === undefined ? null : heldAt(state.doc, at);
      return {
        editable: isEditable,
        up: blocks !== null && canMove(state.doc, blocks, -1),
        down: blocks !== null && canMove(state.doc, blocks, 1),
      };
    },
  });
  const move = (by: -1 | 1) => {
    const at = getPos();
    if (at === undefined) return;
    const { state } = editor.view;
    const moved = heldAt(state.doc, at);
    // Where it will be is where a mark on it goes, which nobody sees.
    const tried = state.tr.setSelection(new MarkedBlocks(state.doc, moved.from));
    moveBy(tried, moved, by);
    changeBlock({ editor, getPos }, (tr) => moveBy(tr, moved, by));
    // It is drawn anew there, and what was pressed is gone.
    requestAnimationFrame(() => {
      const drawn = editor.view.nodeDOM(tried.selection.from) as HTMLElement | null;
      drawn?.querySelector<HTMLElement>("[data-block-more]")?.focus();
    });
  };
  return {
    editable,
    usable: editable || locked,
    items: [
      {
        label: t("shell.moveUp"),
        separated: true,
        keys: formatChord("Alt+ArrowUp", platform),
        withheld: up ? null : t("shell.atTop"),
        run: () => move(-1),
      },
      {
        label: t("shell.moveDown"),
        keys: formatChord("Alt+ArrowDown", platform),
        withheld: down ? null : t("shell.atBottom"),
        run: () => move(1),
      },
      {
        label: t("pages.inText.remove"),
        separated: true,
        run: () => {
          changeBlock({ editor, getPos }, remove);
          // Under a thumb that would bring up the keyboard.
          if (!touchSized()) editor.view.focus();
        },
      },
    ],
  };
}
