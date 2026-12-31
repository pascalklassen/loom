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
import { settling, type Lifted } from "@loom/ui/lib/motion";
import { cn } from "@loom/ui/lib/class-names";
import { Selection, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useEditorState, type Editor } from "@tiptap/react";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { dropAt, moveBeside } from "./beside.ts";
import { act, addAt, closeMenu, follow, grip, grippedIn } from "./block-editing.ts";
import { BlockMenuItems } from "./block-menu.tsx";
import { glideBlocks, liftBlocks } from "./block-motion.ts";
import { columnAt, columnOf, columnsAround, rectAt, tabUnder } from "./drawn-blocks.ts";
import { scrollerOf, scrollNearEdges } from "./edge-scroll.ts";
import { blocksOf, boxesAround, held, isColumn, landings, markAround, markTo } from "./blocks.ts";
import { caretIntoSight, showTab } from "./shown-tabs.ts";
import { sideAt, type SideLanding } from "./side-landing.ts";

/** How far a press may stray and still be a click. */
const click = 5;
/** How far from a block the pointer can be to mean it, in the room between two. */
const near = 24;
/** How high "+" and the grip are, in px. */
const gripHeight = 24;
/** How long a drag rests on the name of a tab before that one shows, in ms. */
const rest = 500;

/** How far in a block is at least in a box with room of its own, in px. Others are as far out as their first block. */
const inset = 8;
/** What "+" and the grip take beside a block, and the grip alone, with their distance from it, in px. */
const wide = { both: 48, grip: 18, off: 4 };

/** The block at this height, in the column under the pointer: the innermost, or the nearest between two. */
function blockAtHeight(view: EditorView, x: number, y: number): number | null {
  let found: number | null = null;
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

/**
 * The block that the pointer means. Left of a box, such as a card, that is the box, and never
 * what is in it. So of boxes in one another each has the room up to its own edge.
 */
function blockUnder(view: EditorView, x: number, y: number): number | null {
  const { doc } = view.state;
  let found = blockAtHeight(view, x, y);
  let left = found === null ? undefined : rectAt(view, found)?.left;
  if (found === null || left === undefined) return found;
  for (const box of boxesAround(doc, found)) {
    const edge = rectAt(view, box)?.left;
    if (isColumn(doc.nodeAt(box)!) || edge === undefined || left - edge < inset) continue;
    if (x >= edge) break;
    found = box;
    left = edge;
  }
  return found;
}

/** Where "+" and the grip stand. */
interface Place {
  /** From the block's first line to its end. */
  style: React.CSSProperties;
  /** How wide the grip is where a box leaves room for it alone; null where "+" has room too. */
  grip: number | null;
}

/**
 * Beside the block's first line, and as far in as its list or what else it is in. A box with room
 * of its own has them at its upper corner: its first line may be one of many boxes in it.
 */
function placeBeside(view: EditorView, pos: number, frame: HTMLElement): Place {
  const block = view.nodeDOM(pos) as HTMLElement;
  const line = block.matches("p, h1, h2, h3")
    ? block
    : (block.querySelector<HTMLElement>(
        block.matches(".card-block") ? "[data-first-line], p, h1, h2, h3" : "[data-first-line], p",
      ) ?? block);
  const drawn = block.getBoundingClientRect();
  const first = line.getBoundingClientRect();
  // What is marked as one is a line whole, however high it is.
  const isLine = "firstLine" in line.dataset;
  const lineHeight =
    (!isLine && Number.parseFloat(getComputedStyle(line).lineHeight)) || first.height;
  const isCorner =
    block.matches(".card-block, .tabs-block, .styled, [data-columns]") &&
    first.left - drawn.left >= inset;
  const middle = isCorner
    ? drawn.top + gripHeight / 2
    : first.top + Math.min(first.height, lineHeight) / 2;
  const top = middle - gripHeight / 2;
  const around = frame.getBoundingClientRect();
  const { left } = block.localName === "li" ? block.parentElement!.getBoundingClientRect() : drawn;
  const room = boxesAround(view.state.doc, pos)
    .map((box) => left - (rectAt(view, box)?.left ?? left))
    .find((each) => each >= inset);
  const isNarrow = room !== undefined && room < wide.both + wide.off;
  // Clear of the box's edge.
  const width = isNarrow ? Math.min(wide.grip, room - 1) : null;
  const off = width === null ? wide.off : Math.min(wide.off, room! - 1 - width);
  return {
    style: {
      top: top - around.top,
      height: Math.max(gripHeight, drawn.bottom - top),
      right: around.right - left + off,
    },
    grip: width,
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
  const [place, setPlace] = useState<Place>({ style: {}, grip: null });
  const [landing, setLanding] = useState<Landing | SideLanding | null>(null);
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

  // Their ground shows on the way to the grip too, which stands outside of them (page.css).
  useLayoutEffect(() => {
    const columns = isThere ? columnsAround(doc, at) : null;
    const drawn = columns === null ? null : (view.nodeDOM(columns) as HTMLElement | null);
    if (!drawn) return;
    drawn.dataset["pointed"] = "";
    return () => {
      delete drawn.dataset["pointed"];
    };
  }, [view, at, isThere, doc]);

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
    const by = x - now.x;
    const drag = { x, y, left: now.left + by, by };
    // On the name of a tab it waits for what is in there.
    const side = tab === null ? sideAt(view, block.at, drag) : null;
    setLanding(side ?? landingAt(view, block.at, drag));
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
  const drop = (lands: Landing | SideLanding) => {
    const lifted = copy.current;
    copy.current = null;
    const blocks = held(view.state, grippedIn(view.state)?.at);
    if (!blocks) return lifted?.putBack();
    const move = () =>
      act(view, (tr, each) =>
        "beside" in lands ? moveBeside(tr, each, lands.beside) : dropAt(tr, each, lands.pos),
      );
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
  // Between two columns there is room for the grip alone, and in most boxes too.
  const column = columnOf(doc, at);
  const isAlone = place.grip !== null || (column !== null && doc.resolve(column).index() > 0);
  const frameRect = landing && frame.current!.getBoundingClientRect();
  return (
    <>
      <div className="pointer-events-none absolute z-10 max-sm:invisible" style={place.style}>
        {/* In sight beside a block that is higher than the page. */}
        <div ref={buttons} className="pointer-events-auto sticky top-2 flex text-muted-foreground">
          {!isAlone && (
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
                style={place.grip === null ? undefined : { width: place.grip }}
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
              <BlockMenuItems
                editor={editor}
                addBelow={isAlone ? () => addAt(view, at) : undefined}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {landing && frameRect && (
        <div
          aria-hidden
          data-slot="landing"
          className={cn(
            "pointer-events-none absolute z-20 rounded-full bg-landing",
            "beside" in landing ? "w-1 -translate-x-1/2" : "h-1 -translate-y-1/2",
          )}
          style={
            "beside" in landing
              ? {
                  top: landing.top - frameRect.top,
                  left: landing.x - frameRect.left,
                  height: landing.bottom - landing.top,
                }
              : {
                  top: landing.y - frameRect.top,
                  left: landing.left - frameRect.left,
                  width: landing.right - landing.left,
                }
          }
        />
      )}
    </>
  );
}
