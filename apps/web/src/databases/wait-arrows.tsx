// The arrows of a timeline between rows that wait for each other: from the end of a bar to
// the start of the one that waits for it, behind both. Where that begins too early the
// arrow leads back to it, or straight down where the two are at the same time. They say
// nothing to a screen reader: each line says itself what it waits for.

import { cn } from "@loom/ui/lib/class-names";
import type { CSSProperties } from "react";

/** A line's bar: its ends in shares of the width, and where its words are beside it. */
export interface BarPlace {
  start: number;
  end: number;
  /** Its words stand before it, so an arrow comes and goes above or below. */
  wordsBefore: boolean;
  wordsAfter: boolean;
}

export interface WaitArrow {
  from: BarPlace;
  to: BarPlace;
  /** Their lines, from the top. */
  fromLine: number;
  toLine: number;
  isEarly: boolean;
}

const percent = (share: number) => `${share * 100}%`;
/** So far from its end an arrow leaves a bar, or its middle where that is short. */
const inside = "0.5rem";
const nearEnd = ({ start, end }: BarPlace) =>
  `max(${percent((start + end) / 2)}, ${percent(end)} - ${inside})`;
const nearStart = ({ start, end }: BarPlace) =>
  `min(${percent((start + end) / 2)}, ${percent(start)} + ${inside})`;

const middle = (line: number) => `${line + 0.5} * var(--line)`;
/** The edge of a line's bar that is nearest to another line. */
const edge = (line: number, isOver: boolean) =>
  isOver ? `${line + 1} * var(--line) - var(--gap)` : `${line} * var(--line) + var(--gap)`;

type Head = "right" | "left" | "down" | "up";
const heads: Record<Head, string> = {
  right: "-right-px border-y-4 border-l-5 border-y-transparent border-l-current",
  left: "-left-px border-y-4 border-r-5 border-y-transparent border-r-current",
  down: "-bottom-px border-x-4 border-t-5 border-x-transparent border-t-current",
  up: "-top-px border-x-4 border-b-5 border-x-transparent border-b-current",
};

/** From where to where it goes, which edges of that box are drawn, and where its head is. */
function drawn({ from, to, fromLine, toLine }: WaitArrow): {
  left: string;
  right: string;
  top: string;
  bottom: string;
  edges: string;
  head: Head;
  /** Where the head stands along its edge. */
  headAt: string;
} {
  const isDown = toLine > fromLine;
  const on = (own: string, others: string) => ({
    top: isDown ? own : others,
    bottom: isDown ? others : own,
  });
  const isAfter = to.start >= from.end - 1e-6;
  const isBefore = to.end <= from.start + 1e-6;
  const towards: Head = isDown ? "down" : "up";
  if (isAfter && !to.wordsBefore) {
    return {
      left: nearEnd(from),
      right: percent(to.start),
      ...on(edge(fromLine, isDown), middle(toLine)),
      edges: isDown ? "rounded-bl-md border-b border-l" : "rounded-tl-md border-t border-l",
      head: "right",
      headAt: isDown ? "bottom-0 translate-y-1/2" : "top-0 -translate-y-1/2",
    };
  }
  if (isBefore && from.wordsBefore && !to.wordsAfter) {
    return {
      left: percent(to.end),
      right: nearStart(from),
      ...on(edge(fromLine, isDown), middle(toLine)),
      edges: isDown ? "rounded-br-md border-r border-b" : "rounded-tr-md border-t border-r",
      head: "left",
      headAt: isDown ? "bottom-0 translate-y-1/2" : "top-0 -translate-y-1/2",
    };
  }
  if (isAfter || isBefore) {
    const [left, right] = isAfter
      ? [percent(from.end), nearStart(to)]
      : [nearEnd(to), percent(from.start)];
    const corner = isAfter
      ? cn("border-r", isDown ? "rounded-tr-md border-t" : "rounded-br-md border-b")
      : cn("border-l", isDown ? "rounded-tl-md border-t" : "rounded-bl-md border-b");
    return {
      left,
      right,
      ...on(middle(fromLine), edge(toLine, !isDown)),
      edges: corner,
      head: towards,
      headAt: isAfter ? "right-0 translate-x-1/2" : "left-0 -translate-x-1/2",
    };
  }
  const x = nearEnd({
    start: Math.max(from.start, to.start),
    end: Math.min(from.end, to.end),
    wordsBefore: false,
    wordsAfter: false,
  });
  return {
    left: x,
    right: x,
    ...on(edge(fromLine, isDown), edge(toLine, !isDown)),
    edges: "border-l",
    head: towards,
    headAt: "left-0 -translate-x-1/2",
  };
}

/** Stands in the same box as the lines, whose height is `--line`, with `--gap` over and under a bar. */
export const WaitArrows = ({ arrows }: { arrows: readonly (WaitArrow & { key: string })[] }) => (
  <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
    {arrows.map((arrow) => {
      const { left, right, top, bottom, edges, head, headAt } = drawn(arrow);
      const box: CSSProperties = {
        left: `calc(${left})`,
        width: left === right ? 0 : `calc(${right} - ${left})`,
        top: `calc(${top})`,
        height: `calc(${bottom} - (${top}))`,
      };
      return (
        <span
          key={arrow.key}
          data-arrow={arrow.isEarly ? "early" : ""}
          className={cn(
            "absolute border-current",
            edges,
            arrow.isEarly ? "text-destructive" : "text-muted-foreground",
          )}
          style={box}
        >
          <span className={cn("absolute size-0", heads[head], headAt)} />
        </span>
      );
    })}
  </div>
);
