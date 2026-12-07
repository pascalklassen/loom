// The Transcript as a virtualized list (docs/decisions/ui-and-editor.md:
// @tanstack/react-virtual). It reads only the row order, so it re-renders when
// a row is added, not while one streams; each row reads its own key. While the
// person is at the bottom, the list follows new text down.

import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef } from "react";
import { TranscriptRowView } from "./transcript-rows.tsx";
import { useTranscriptOrder } from "./transcript-store.ts";

/** Closer to the bottom than this counts as at the bottom. */
const stickDistance = 48;

export function TranscriptList({ sessionId }: { sessionId: string }) {
  // The virtualizer is one mutable object whose methods read fresh state; the
  // React Compiler would memoize calls on it.
  "use no memo";
  const order = useTranscriptOrder(sessionId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const virtualizer = useVirtualizer({
    count: order.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 72,
    getItemKey: (index) => order[index] ?? index,
    overscan: 6,
    initialRect: { width: 800, height: 600 },
  });

  // Follow the text down while the person is at the bottom.
  useEffect(() => {
    const scroller = scrollRef.current;
    const inner = innerRef.current;
    if (!scroller || !inner) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={scrollRef}
      role="log"
      aria-label="Transcript"
      className="min-h-0 flex-1 overflow-y-auto"
      onScroll={(event) => {
        const scroller = event.currentTarget;
        atBottom.current =
          scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < stickDistance;
      }}
    >
      <div
        ref={innerRef}
        className="relative mx-auto w-full max-w-3xl"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            ref={virtualizer.measureElement}
            data-index={item.index}
            className="absolute top-0 left-0 flex w-full flex-col px-6 py-2"
            style={{ transform: `translateY(${item.start}px)` }}
          >
            <TranscriptRowView sessionId={sessionId} rowId={order[item.index]!} />
          </div>
        ))}
      </div>
    </div>
  );
}
