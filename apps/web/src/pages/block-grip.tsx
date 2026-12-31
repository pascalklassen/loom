// "+" and the grip, beside the block under the pointer. "+" adds a line below it;
// the grip is dragged to move it, and clicked for its menu, which `Enter` on a
// marked block opens too. Under touch neither shows: nothing is dragged there.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DragHandle } from "@loom/ui/components/drag-handle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { isCard } from "@loom/pages";
import { settling, type Lifted } from "@loom/ui/lib/motion";
import { Selection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useEditorState, type Editor } from "@tiptap/react";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { act, addAt, closeMenu, follow, grip, grippedIn } from "./block-editing.ts";
import { BlockMenuItems } from "./block-menu.tsx";
import { glideBlocks, liftBlocks } from "./block-motion.ts";
import { columnAt, columnOf, rectAt, tabUnder } from "./drawn-blocks.ts";
import { scrollerOf, scrollNearEdges } from "./edge-scroll.ts";
import { blocksOf, held, landings, markAround, markTo, moveTo } from "./blocks.ts";
import { caretIntoSight, showTab } from "./shown-tabs.ts";

/** How far a press may stray and still be a click. */
const click = 5;
/** How far from a block the pointer can be to mean it, in the room between two. */
const near = 24;
/** How long a drag rests on the name of a tab before that one shows, in ms. */
const rest = 500;

/** How far left of a card the pointer can be to mean the card: as far as its "+" and its grip go. */
const besideCard = { inText: 56, inColumn: 32 };

/** The card that the pointer is right beside. In it the pointer means one of its blocks, whose grip is in its padding. */
function cardBeside(view: EditorView, x: number, y: number): number | null {
  const { doc } = view.state;
  const found = blocksOf(doc).find((pos) => {
    if (!isCard(doc.nodeAt(pos))) return false;
    const rect = rectAt(view, pos);
    if (!rect || y < rect.top || y > rect.bottom) return false;
    const away = rect.left - x;
    return away > 0 && away <= besideCard[columnOf(doc, pos) === null ? "inText" : "inColumn"];
  });
  return found ?? null;
}

/** The block at this height, in the column under the pointer: the innermost, or the nearest between two. */
function blockUnder(view: EditorView, x: number, y: number): number | null {
  let found = cardBeside(view, x, y);
  if (found !== null) return found;
  let distance = near;
  const column = columnAt(view, x, y);
  for (const pos of blocksOf(view.state.doc)) {
    if (columnOf(view.state.doc, pos) !== column) continue;
    const rect = rectAt(view, pos);
    if (!rect) continue;
    const away = Math.max(rect.top - y, y - rect.bottom, 0);
    if (away > distance || (away === distance && away > 0)) continue;
    found = pos;
    distance = away;
  }
  return found;
}

/** Beside the middle of the block's first line, and as far in as its list or what else it is in. */
function placeBeside(view: EditorView, pos: number, frame: HTMLElement): React.CSSProperties {
  const block = view.nodeDOM(pos) as HTMLElement;
  const line = block.matches("p, h1, h2, h3")
    ? block
    : (block.querySelector<HTMLElement>(
        block.matches(".card-block") ? "[data-first-line], p, h1, h2, h3" : "[data-first-line], p",
      ) ?? block);
  const { top, height } = line.getBoundingClientRect();
  // What is marked as one is a line whole, however high it is.
  const isLine = "firstLine" in line.dataset;
  const lineHeight = (!isLine && Number.parseFloat(getComputedStyle(line).lineHeight)) || height;
  const around = frame.getBoundingClientRect();
  const isItem = block.localName === "li";
  const { left } = (isItem ? block.parentElement! : block).getBoundingClientRect();
  return {
    top: top + Math.min(height, lineHeight) / 2 - around.top,
    // A little off it.
    right: `calc(${around.right - left}px + 0.25rem)`,
  };
}

/** A place a block can land, and the line that shows it. */
interface Landing {
  pos: number;
  y: number;
  left: number;
  right: number;
}

/** The place nearest to the pointer; of two at one height, the one as far in as `left`. */
function landingAt(
  view: EditorView,
  at: number,
  { x, y, left }: { x: number; y: number; left: number },
): Landing | null {
  const { doc } = view.state;
  const blocks = held(view.state, at);
  if (!blocks) return null;
  const column = columnAt(view, x, y);
  const all = landings(doc, blocks).flatMap((pos): Landing[] => {
    if (columnOf(doc, pos) !== column) return [];
    const { nodeBefore, nodeAfter } = doc.resolve(pos);
    const before = nodeBefore && rectAt(view, pos - nodeBefore.nodeSize);
    const after = nodeAfter && rectAt(view, pos);
    const beside = after ?? before;
    if (!beside) return [];
    // In a section that is shut.
    if (nodeBefore && nodeAfter && !(before && after)) return [];
    let middle = after ? after.top - 2 : before!.bottom + 2;
    if (before && after) middle = (before.bottom + after.top) / 2;
    return [{ pos, y: middle, left: beside.left, right: beside.right }];
  });
  const closest = Math.min(...all.map((each) => Math.abs(each.y - y)));
  return (
    all
      .filter((each) => Math.abs(each.y - y) < closest + 6)
      .toSorted((a, b) => Math.abs(a.left - left) - Math.abs(b.left - left))[0] ?? null
  );
}

/** The pointer on the grip, from the press on. */
interface Press {
  x: number;
  y: number;
  at: number;
  /** Where the block's left edge was. */
  left: number;
  pointerX: number;
  pointerY: number;
}

export function BlockGrip({
  editor,
  frame,
}: {
  editor: Editor;
  /** What it is placed in, where the pointer is followed. */
  frame: RefObject<HTMLDivElement | null>;
}) {
  const { view } = editor;
  const { doc, gripped } = useEditorState({
    editor,
    selector: (now) => ({ doc: now.editor.state.doc, gripped: grippedIn(now.editor.state) }),
    equalityFn: (a, b) => a.doc === b?.doc && a.gripped === b.gripped,
  });
  const [over, setOver] = useState<number | null>(null);
  const [place, setPlace] = useState<React.CSSProperties>({});
  const [landing, setLanding] = useState<Landing | null>(null);
  const buttons = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  /** What follows the pointer in a drag. */
  const copy = useRef<Lifted | null>(null);
  /** The tab the drag is over the name of, which shows in a moment. */
  const overTab = useRef<{ at: number; shows: number } | null>(null);
  /** What had the focus before the menu took it. */
  const focused = useRef<Element | null>(null);

  // Once pressed, the grip stays until it is let go: a drag starts across the room
  // between two blocks, where the pointer is over neither.
  const at = gripped?.at ?? over;
  const isThere = at !== null && at < doc.content.size && doc.nodeAt(at) !== null;

  useEffect(() => {
    const around = frame.current!;
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || press.current) return;
      if (buttons.current?.contains(event.target as Node)) return;
      // The blocks move under it while columns are made wider.
      if ((event.target as Element).matches(".column-edge[data-held]")) return setOver(null);
      setOver(blockUnder(view, event.clientX, event.clientY));
    };
    const leave = () => {
      if (!press.current) setOver(null);
    };
    around.addEventListener("pointermove", move);
    around.addEventListener("pointerleave", leave);
    return () => {
      around.removeEventListener("pointermove", move);
      around.removeEventListener("pointerleave", leave);
    };
  }, [view, frame]);

  useEffect(() => {
    const changed = ({ transaction: tr }: { transaction: Transaction }) => {
      if (!tr.docChanged) return;
      setOver((pos) => (pos === null ? null : follow(tr, pos)));
      const pressed = press.current && follow(tr, press.current.at);
      if (press.current && pressed !== null) press.current.at = pressed;
      else press.current = null;
    };
    editor.on("transaction", changed);
    return () => {
      editor.off("transaction", changed);
    };
  }, [editor]);

  useLayoutEffect(() => {
    if (!isThere) return;
    let isOver = false;
    const put = () => {
      if (!isOver) setPlace(placeBeside(view, at, frame.current!));
    };
    put();
    // A block that glides there is measured on its way.
    void settling(view.dom)?.then(put);
    return () => {
      isOver = true;
    };
  }, [view, frame, at, isThere, doc]);

  const letGo = useCallback(() => {
    press.current = null;
    copy.current?.putBack();
    copy.current = null;
    clearTimeout(overTab.current?.shows);
    overTab.current = null;
    setLanding(null);
    if (grippedIn(view.state)?.by !== "drag") return;
    grip(view, null);
    caretIntoSight(view);
  }, [view]);

  const isDragged = gripped?.by === "drag";
  const showLanding = useCallback(() => {
    const now = press.current;
    const block = grippedIn(view.state);
    if (!now || !block) return;
    const { pointerX: x, pointerY: y } = now;
    const tab = tabUnder(view, x, y);
    if (tab !== (overTab.current?.at ?? null)) {
      clearTimeout(overTab.current?.shows);
      const show = () => showTab(view, tab!, { inDrag: true });
      overTab.current = tab === null ? null : { at: tab, shows: window.setTimeout(show, rest) };
    }
    setLanding(landingAt(view, block.at, { x, y, left: now.left + x - now.x }));
  }, [view]);
  useEffect(() => {
    if (!isDragged) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      letGo();
    };
    window.addEventListener("keydown", cancel, { capture: true });
    const stop = scrollNearEdges(
      scrollerOf(frame.current!),
      () => press.current?.pointerY ?? null,
      showLanding,
    );
    return () => {
      window.removeEventListener("keydown", cancel, { capture: true });
      stop();
    };
  }, [isDragged, frame, letGo, showLanding]);

  const isMenuOpen = gripped?.by === "menu";
  const isOpen = useRef(false);
  useEffect(() => {
    if (isMenuOpen) isOpen.current = true;
  }, [isMenuOpen]);
  /** With words selected in several blocks the grip of any of them holds them all. */
  const takeAll = (block: number) => {
    const { tr } = view.state;
    if (markAround(tr, block)) view.dispatch(tr);
  };
  const startDrag = ({ x, y, at: block }: Press) => {
    takeAll(block);
    copy.current = liftBlocks(view, held(view.state, block)!, { x, y });
    grip(view, { at: block, by: "drag" });
  };
  const drop = ({ pos }: Landing) => {
    const lifted = copy.current;
    copy.current = null;
    const blocks = held(view.state, grippedIn(view.state)?.at);
    if (!blocks) return lifted?.putBack();
    const move = () => act(view, (tr, each) => moveTo(tr, each, pos));
    glideBlocks(view, move, lifted ? { blocks, copy: lifted } : undefined);
    lifted?.drop();
  };
  const markUpTo = (block: number) => {
    const { tr } = view.state;
    if (markTo(tr, block)) view.dispatch(tr);
    view.focus();
  };
  const openMenu = (block: number) => {
    takeAll(block);
    if (focused.current === document.body) {
      // There is no caret yet, so it goes to this block.
      const { state } = view;
      const { to } = held(state, block)!;
      view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(to), -1)));
    }
    grip(view, { at: block, by: "menu" });
  };
  const shutMenu = () => {
    // The focus leaving the menu says so once more.
    if (!isOpen.current) return;
    isOpen.current = false;
    closeMenu(view);
    const before = focused.current;
    focused.current = null;
    // The caption is being written now, or it is asked where the block goes.
    if (["caption", "where"].includes(grippedIn(view.state)?.by ?? "")) return;
    // A chat that was asked has it, and keeps it.
    if (document.activeElement?.closest("[data-side-place]")) return;
    // The title, say.
    if (before instanceof HTMLElement && before !== document.body && before !== view.dom) {
      before.focus({ preventScroll: true });
    } else view.focus();
  };

  if (!isThere) return null;
  // Between two columns there is room for the grip alone.
  const column = columnOf(doc, at);
  const isBetween = column !== null && doc.resolve(column).index() > 0;
  const frameRect = landing && frame.current!.getBoundingClientRect();
  return (
    <>
      <div
        ref={buttons}
        className="absolute z-10 flex -translate-y-1/2 text-muted-foreground max-sm:invisible"
        style={place}
      >
        {!isBetween && (
          <Button
            variant="ghost"
            size="icon-xs"
            tabIndex={-1}
            aria-label={t("pages.block.addBelow")}
            title={t("pages.block.addBelow")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => addAt(view, at)}
          >
            <Plus />
          </Button>
        )}
        <DropdownMenu
          modal={false}
          open={isMenuOpen}
          onOpenChange={(open) => {
            if (!open) shutMenu();
          }}
        >
          <DropdownMenuTrigger asChild>
            <DragHandle
              aria-label={t("pages.block.moveOrChange")}
              title={t("pages.block.gripHelp")}
              onPointerDown={(event) => {
                // It may become a drag, so the menu waits for the release.
                event.preventDefault();
                if (event.button !== 0 || gripped) return;
                focused.current = document.activeElement;
                event.currentTarget.setPointerCapture(event.pointerId);
                const { clientX: x, clientY: y } = event;
                const left = rectAt(view, at)!.left;
                press.current = { x, y, at, left, pointerX: x, pointerY: y };
              }}
              // The focus stays where it is.
              onMouseDown={(event) => event.preventDefault()}
              onPointerMove={({ clientX, clientY }) => {
                const now = press.current;
                if (!now) return;
                now.pointerX = clientX;
                now.pointerY = clientY;
                if (!isDragged) {
                  if (Math.hypot(clientX - now.x, clientY - now.y) < click) return;
                  startDrag(now);
                }
                copy.current?.follow({ x: clientX, y: clientY });
                showLanding();
              }}
              onPointerUp={({ shiftKey }) => {
                const now = press.current;
                const lands = landing;
                if (now && !isDragged && shiftKey) markUpTo(now.at);
                else if (now && !isDragged) openMenu(now.at);
                else if (now && lands) drop(lands);
                letGo();
              }}
              onPointerCancel={letGo}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="min-w-52"
            // The focus is back already, unless the block went away under the menu.
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              shutMenu();
            }}
          >
            <BlockMenuItems editor={editor} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {landing && frameRect && (
        <div
          aria-hidden
          data-slot="landing"
          className="pointer-events-none absolute z-20 h-1 -translate-y-1/2 rounded-full bg-landing"
          style={{
            top: landing.y - frameRect.top,
            left: landing.left - frameRect.left,
            width: landing.right - landing.left,
          }}
        />
      )}
    </>
  );
}
