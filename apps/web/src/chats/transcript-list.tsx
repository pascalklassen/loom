// The Transcript as a virtualized list (@tanstack/react-virtual). It reads only
// the row order, so it re-renders when a row is added, not while one streams;
// each row reads its own key. While the person is at the bottom, the list
// follows new text down, but not what they fold open: that stays under the
// pointer.

import { passageIn, plainText } from "@loom/contract";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { LoaderCircle } from "lucide-react";
import { use, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import type { TextToFind } from "../find/finding.ts";
import { markPassage } from "../palette/found-marks.ts";
import { passageShown, usePassageAsked } from "../palette/passage-to-show.ts";
import { step } from "../shell/trail.ts";
import { ChatColumn } from "./chat-column.tsx";
import { chatToFind } from "./chat-find.ts";
import { FoldsContext, type Folds } from "./folds.ts";
import { TranscriptRowView } from "./transcript-rows.tsx";
import {
  TranscriptStoreContext,
  useChatSession,
  useTranscriptOrder,
  useTranscriptRow,
  type TranscriptStore,
} from "./transcript-store.ts";

export interface TranscriptListHandle {
  /** The whole chat, to find words in, with the cards beside it that wait for the person. */
  toFind: (cards: HTMLElement) => TextToFind;
}

/** Closer to the bottom than this counts as at the bottom. */
const stickDistance = 48;

function isAtBottom(scroller: HTMLElement | null): boolean {
  if (!scroller) return true;
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < stickDistance;
}

export function TranscriptList({
  sessionId,
  ref,
}: {
  sessionId: string;
  ref?: Ref<TranscriptListHandle>;
}) {
  // The virtualizer is one mutable object whose methods read fresh state; the
  // React Compiler would memoize calls on it.
  "use no memo";
  const order = useTranscriptOrder(sessionId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const folds = useMemo<Folds>(
    () => ({
      open: new Set(),
      onFold: (opens) => {
        atBottom.current = false;
        if (!opens) requestAnimationFrame(() => (atBottom.current = isAtBottom(scrollRef.current)));
      },
    }),
    [],
  );

  const [markedRow, setMarkedRow] = useState<string | null>(null);
  const virtualizer = useVirtualizer({
    count: order.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 48,
    getItemKey: (index) => order[index] ?? index,
    overscan: 6,
    rangeExtractor: (range) => {
      const marked = markedRow === null ? -1 : order.indexOf(markedRow);
      const drawn = defaultRangeExtractor(range);
      return marked === -1 || drawn.includes(marked)
        ? drawn
        : [...drawn, marked].toSorted((a, b) => a - b);
    },
    initialRect: { width: 800, height: 600 },
  });

  const store = use(TranscriptStoreContext);
  useImperativeHandle(
    ref,
    () => ({
      toFind: (cards) =>
        chatToFind({
          store,
          sessionId,
          scroller: scrollRef.current!,
          cards,
          drawRow: (index, isDrawn) => {
            atBottom.current = false;
            const start = isDrawn ? undefined : virtualizer.getOffsetForIndex(index, "start")?.[0];
            if (start !== undefined) scrollRef.current!.scrollTop = start;
          },
        }),
    }),
    [store, sessionId, virtualizer],
  );

  // Follow the text down while the person is at the bottom.
  useEffect(() => {
    const scroller = scrollRef.current;
    const inner = innerRef.current;
    if (!scroller || !inner) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(inner);
    // A card that opens above the message box leaves less room here.
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  // What the person just sent shows, wherever they had scrolled to.
  const lastRowId = order.at(-1) ?? "";
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !lastRowId.startsWith("user:")) return;
    atBottom.current = true;
    scroller.scrollTop = scroller.scrollHeight;
  }, [lastRowId]);

  // A match opened from Search. Its row stays drawn, so its marks last as the person scrolls.
  const asked = usePassageAsked(step.chat(sessionId));
  const unmark = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!asked || order.length === 0) return;
    const rowId = order[passageIn(textsOf(sessionId, order, store), asked)?.text ?? -1];
    if (rowId === undefined) {
      passageShown();
      return;
    }
    atBottom.current = false;
    setMarkedRow(rowId);
    virtualizer.scrollToIndex(order.indexOf(rowId), { align: "center" });
    // Once the rows around it are measured and it has its place.
    return afterFrames(3, () => {
      const scroller = scrollRef.current;
      const row = scroller?.querySelector(`[data-row="${CSS.escape(rowId)}"]`);
      unmark.current?.();
      unmark.current = scroller && row ? markPassage(row, asked, scroller) : null;
      passageShown();
    });
    // The virtualizer is the same object for good.
  }, [asked, order, sessionId, store, virtualizer]);
  useEffect(() => () => unmark.current?.(), []);

  return (
    <div
      ref={scrollRef}
      role="log"
      aria-label="Transcript"
      className="min-h-0 flex-1 overflow-y-auto"
      onScroll={(event) => {
        atBottom.current = isAtBottom(event.currentTarget);
      }}
    >
      <FoldsContext value={folds}>
        <ChatColumn ref={innerRef} className="py-4">
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => (
              <div
                key={item.key}
                ref={virtualizer.measureElement}
                data-index={item.index}
                data-row={order[item.index]}
                className="absolute top-0 left-0 flex w-full flex-col"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <TranscriptRowView sessionId={sessionId} rowId={order[item.index]!} />
              </div>
            ))}
          </div>
          <Working sessionId={sessionId} lastRowId={lastRowId} />
        </ChatColumn>
      </FoldsContext>
    </div>
  );
}

/** What each row says, as Search knows it: the person's words and Claude's, nothing of the others. */
function textsOf(sessionId: string, order: readonly string[], store: TranscriptStore): string[] {
  return order.map((rowId) => {
    const row = store.row(sessionId, rowId);
    if (row?.kind === "user") return row.text;
    return row?.kind === "text" && !row.thinking ? plainText(row.text) : "";
  });
}

/** Runs something some frames from now, unless it is called off. */
function afterFrames(count: number, run: () => void): () => void {
  let frame = requestAnimationFrame(function next() {
    if ((count -= 1) <= 0) run();
    else frame = requestAnimationFrame(next);
  });
  return () => cancelAnimationFrame(frame);
}

/** Says that Claude works while nothing above it does: before its first words, and between steps. */
function Working({ sessionId, lastRowId }: { sessionId: string; lastRowId: string }) {
  const working = useChatSession(sessionId)?.state === "working";
  const last = useTranscriptRow(sessionId, lastRowId);
  const shows =
    (last?.kind === "text" && last.streaming) || (last?.kind === "tool" && !last.result);
  if (!working || shows) return null;
  return (
    <p className="flex min-h-7 items-center gap-2 text-row text-muted-foreground">
      <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
      Claude is working
    </p>
  );
}
