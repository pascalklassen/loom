// New rows that are typed one after the other in a table or a list: which lines are there, what
// was typed in each, and which of them are on their way to the server. Each line draws itself
// (new-row.tsx).

import type { Page, Property } from "@loom/contract";
import { useLayoutEffect, useRef, useState } from "react";
import { isUnfocused } from "../unfocused.ts";
import { titleOf, type Naming } from "./new-row.tsx";
import { openValue, valueSpot, type TypedAhead } from "./values/from-value-to-value.ts";

/** What new rows are typed with. */
export interface Start {
  /** The group they are made in. */
  column?: string | undefined;
  /** The row they are sub-items of. */
  parent?: string | undefined;
  /** They stand after all that show. */
  atEnd?: true;
  /** Then the row they come after, if there is any. */
  after?: string | undefined;
}

/** Whether its values are typed where they stand (`TypedValue`). */
const isTyped = ({ type }: Property) => type === "text" || type === "number" || type === "web";

/** A new row that gets its title, or is on its way to the server with it. */
interface NewLine {
  line: number;
  title: string;
  making: boolean;
  goesOn?: boolean;
}
/** New rows that are typed one after the other. */
interface Run {
  start: Start;
  lines: readonly NewLine[];
  /** The last one that is there. */
  under?: string | undefined;
  /** What is so by now, whenever it was drawn last. */
  now: {
    under?: string | undefined;
    /** Each is made after the one before. */
    turn: Promise<void>;
    waiting: number;
    /** What is typed in the last line. */
    typed: string;
    /** The person ended it, so the last one has the focus once it is there, unless they went on. */
    isOver?: boolean;
  };
}

/**
 * The new row that gets its title: nothing is made before that is typed, so Esc
 * leaves nothing behind. `first` is the Property that Tab goes on to, `label` what titles
 * are called there. Enter starts another one under it.
 */
export function useNaming(
  make: (
    title: string,
    by: "enter" | "tab" | null,
    start: Start & { under: string | undefined },
  ) => Promise<Page | null>,
  first: Property | undefined,
  label: string,
): { naming: Naming | null; start: (from: HTMLElement, start?: Start) => void } {
  const [run, setRun] = useState<Run | null>(null);
  const nextLine = useRef(0);
  /** What it was started with, which has the focus again when it isn't made. */
  const startedFrom = useRef<HTMLElement | null>(null);
  /** What was typed for its first value before it was there. */
  const already = useRef<TypedAhead | null>(null);
  /** The row that is there now, and what was pressed at its title's end. */
  const [made, setMade] = useState<{ id: string; by: "enter" | "tab" | null } | null>(null);
  useLayoutEffect(() => {
    if (!made) return;
    // Whoever went on to something else meanwhile stays there.
    if (made.by === "enter" && isUnfocused()) titleOf(made.id)?.focus();
    if (made.by === "tab") {
      if (first) openValue(valueSpot(made.id, first.id), already.current);
      else titleOf(made.id)?.focus();
    }
    setMade(null);
  }, [made, first]);
  const newLine = (): NewLine => ({
    line: (nextLine.current += 1),
    title: "",
    making: false,
  });
  /** Another New may have been pressed meanwhile. */
  const changeRun = ({ now }: Run, change: (run: Run) => Run) =>
    setRun((latest) => {
      if (latest?.now !== now) return latest;
      const next = change(latest);
      return next.lines.length === 0 ? null : next;
    });

  const keep = (of: Run, { line }: NewLine, title: string, by: "enter" | "tab" | null) => {
    already.current = null;
    const startsNext = by === "enter";
    changeRun(of, (latest) => ({
      ...latest,
      lines: latest.lines.flatMap((each, index) => {
        if (each.line !== line) return each;
        const goesOn = by === "tab" && first !== undefined && isTyped(first);
        const kept = { ...each, title, making: true, goesOn };
        if (!startsNext || index < latest.lines.length - 1) return kept;
        of.now.typed = "";
        return [kept, newLine()];
      }),
    }));
    if (startsNext && line !== of.lines.at(-1)!.line) {
      [...document.querySelectorAll<HTMLElement>("[data-new-title]")].at(-1)?.focus();
    }
    of.now.waiting += 1;
    of.now.turn = of.now.turn.then(async () => {
      const row = await make(title, by, { ...of.start, under: of.now.under });
      of.now.waiting -= 1;
      if (row) of.now.under = row.id;
      changeRun(of, (latest) => {
        if (row) {
          return {
            ...latest,
            under: row.id,
            lines: latest.lines.filter((each) => each.line !== line),
          };
        }
        // Its title is typed again, in place of the next one's unless that has begun.
        const last = latest.lines.at(-1)!;
        const isBegun = last.line === line || last.making || of.now.typed.trim() !== "";
        return {
          ...latest,
          lines: (isBegun ? latest.lines : latest.lines.slice(0, -1)).map((each) =>
            each.line === line ? { ...each, making: false, goesOn: false } : each,
          ),
        };
      });
      if (row && (!startsNext || (of.now.isOver && of.now.waiting === 0))) {
        setMade({ id: row.id, by });
      }
    });
  };
  const asNaming = (of: Run, each: NewLine): Naming => ({
    ...of.start,
    ...each,
    label,
    typed: (title) => {
      if (each.line === of.lines.at(-1)!.line) of.now.typed = title;
    },
    keep: (title, by) => keep(of, each, title, by),
    ...(each.goesOn
      ? {
          onWith: (typed: TypedAhead) => {
            already.current = typed;
          },
        }
      : {}),
    cancel: (isLeft) => {
      if (!isLeft && of.now.waiting > 0) of.now.isOver = true;
      else if (!isLeft) {
        const above = of.under === undefined ? null : titleOf(of.under);
        (above ?? startedFrom.current)?.focus();
      }
      changeRun(of, (latest) => ({
        ...latest,
        lines: latest.lines.filter(({ line }) => line !== each.line),
      }));
    },
  });
  return {
    start: (from, start = {}) => {
      startedFrom.current = from;
      const now = { turn: Promise.resolve(), waiting: 0, typed: "" };
      setRun({ start, lines: [newLine()], now });
    },
    naming: run && {
      ...asNaming(run, run.lines.at(-1)!),
      over: run.lines.slice(0, -1).map((each) => asNaming(run, each)),
      under: run.under,
    },
  };
}
