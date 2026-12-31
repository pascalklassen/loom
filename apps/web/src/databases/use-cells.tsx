// The keys, the pointer and the clipboard in a table's cells. The cell with the focus is the
// one the person is at: the arrow keys go to the next one, with Shift they pick all up to it,
// and so do Shift and a press, and a press that is dragged over others. What is picked, or
// else that one cell, is copied, pasted into, filled and emptied together.

import { mostInOneAct, titleColumn, type Property, type StoredValue } from "@loom/contract";
import { copiedCells, type GivenValues } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import {
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { formatChord, isTextField } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { usePageNames } from "../pages/linked.ts";
import { usePages } from "../pages/pages-query.ts";
import { copyText } from "../shell/copy-text.ts";
import {
  cellBeside,
  rangeOf,
  useCellRange,
  type CellAt,
  type CellRange,
  type CellsInOrder,
} from "./cell-range.ts";
import { emptyCells, fillCells, isFilledIn, pasteCells, type PickedCells } from "./cell-changes.ts";
import { fromClipboard, onClipboard } from "./cells-on-clipboard.ts";
import { BarLine, FloatingBar } from "./floating-bar.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { RowsPicked } from "./selected-rows.tsx";
import { OnPaper } from "./shown-rows.ts";
import { openValue } from "./values/from-value-to-value.ts";
import { goBack, mayGoBack } from "./ways-back.ts";

const platform = detectPlatform();
const isMac = platform === "mac";

const steps: Partial<Record<string, readonly [across: number, down: number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** What stands over the page and works on what is picked in it. */
const overTheTable = "[data-selection-bar], [data-sonner-toaster]";

/** The cell something stands in; null for what is in none, as a row's "…". */
function cellAt(target: EventTarget | null, table: HTMLElement | null): CellAt | null {
  if (!(target instanceof Element) || !table?.contains(target)) return null;
  const cell = target.closest<HTMLElement>("[data-cell]");
  const row = cell?.closest<HTMLElement>("[data-row]");
  return row ? { row: row.dataset["row"]!, column: cell!.dataset["cell"]! } : null;
}

const placeOf = (table: HTMLElement | null, { row, column }: CellAt) =>
  table?.querySelector<HTMLElement>(`[data-row="${row}"] > [data-cell="${column}"]`) ?? null;

/** Gives a cell the focus: what opens or changes its value, or the cell itself where nothing does. */
function focusCell(table: HTMLElement | null, at: CellAt, options?: FocusOptions): void {
  const place = placeOf(table, at);
  if (!place) return;
  const control = place.querySelector<HTMLElement>(
    "[data-row-title], button[data-value], [data-value] button:not(:disabled)",
  );
  // Only then: a press beside a value would give the focus to its cell otherwise.
  if (!control) place.tabIndex = -1;
  (control ?? place).focus(options);
}

export function useCells({
  viewId,
  databaseId,
  table,
  rowIds,
  goesOn,
  columns,
  valuesOf,
  today,
  newRow,
}: {
  viewId: string;
  databaseId: string;
  table: RefObject<HTMLDivElement | null>;
  /** Those that show, as they stand. */
  rowIds: readonly string[];
  /** Those that "Show more" would show under them. */
  goesOn: readonly string[];
  /** The titles', then those of the Properties. */
  columns: readonly Property[];
  valuesOf: (rowId: string) => Readonly<Record<string, StoredValue>>;
  today: string;
  /** What a row holds that is made for what is pasted under the last one; null where none is made. */
  newRow: (() => GivenValues) | null;
}): {
  /** For what the table stands in. */
  inTable: Pick<
    ComponentProps<"div">,
    "onKeyDown" | "onPointerDown" | "onMouseDown" | "onClickCapture"
  >;
  bar: ReactNode;
} {
  const queryClient = useQueryClient();
  const titleOf = usePageNames();
  const pages = usePages();
  const isPickingRows = use(RowsPicked)?.isOn ?? false;
  const isOff = [use(OnlyToRead), use(OnPaper)].some(Boolean);
  const mayPick = !isOff && !isPickingRows;
  /** Looked up as it is needed: the table isn't drawn anew for each cell that is picked. */
  const rangeNow = () => rangeIn(useCellRange.getState().range, viewId);
  /** The press that ended a range ends as a click, which isn't meant for what is under it. */
  const isRanging = useRef(false);
  const inOrder: CellsInOrder = { rows: rowIds, columns: columns.map(({ id }) => id) };

  const clear = () => {
    if (rangeNow()) useCellRange.setState({ range: null });
  };
  /** Picks all from one cell to the other, unless rows are picked. */
  const pick = (from: CellAt, to: CellAt): CellRange | null => {
    const next = mayPick ? rangeOf(viewId, inOrder, { from, to }, mostInOneAct) : null;
    if (next) useCellRange.setState({ range: next });
    return next;
  };

  const valueOf = (rowId: string, property: Property): StoredValue | null =>
    property.id === titleColumn
      ? pages?.find(({ id }) => id === rowId)?.title || null
      : (valuesOf(rowId)[property.id] ?? null);
  const cells = { databaseId, today, valueOf };
  /** Those that are picked, or else the one the person is at. */
  const picked = (): PickedCells | null => {
    const range = rangeNow();
    if (range) {
      const its = new Set(range.columns);
      return { rowIds: range.rows, columns: columns.filter(({ id }) => its.has(id)) };
    }
    const at = cellAt(document.activeElement, table.current);
    const property = at && columns.find(({ id }) => id === at.column);
    return at && property ? { rowIds: [at.row], columns: [property] } : null;
  };
  const copied = ({ rowIds: from, columns: its }: PickedCells) =>
    copiedCells(its, from, { valueOf, titleOf });
  const empty = (at: PickedCells) => void emptyCells(queryClient, cells, at);
  const fill = (at: PickedCells, to: "down" | "right") =>
    void fillCells(queryClient, cells, at, to, copied);
  const paste = (at: PickedCells, source: NonNullable<ReturnType<typeof fromClipboard>>) => {
    const all = [...rowIds, ...goesOn];
    const after = columns.indexOf(at.columns.at(-1)!) + 1;
    void pasteCells(queryClient, cells, source, at, {
      rowIds: all.slice(all.indexOf(at.rowIds.at(-1)!) + 1),
      columns: columns.slice(after),
      newRow,
      last: all.at(-1),
    });
    const wide = Array.isArray(source) ? source : source.rows;
    const first = { row: at.rowIds[0]!, column: at.columns[0]!.id };
    const last = {
      row: rowIds[rowIds.indexOf(first.row) + Math.max(wide.length, at.rowIds.length) - 1],
      column:
        columns[columns.indexOf(at.columns[0]!) + Math.max(wide[0]!.length, at.columns.length) - 1]
          ?.id,
    };
    // What was pasted is picked, to see where it went.
    if (wide.length === 1 && wide[0]!.length === 1 && !rangeNow()) return;
    pick(first, {
      row: last.row ?? rowIds.at(-1)!,
      column: last.column ?? columns.at(-1)!.id,
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (isOff || event.defaultPrevented || event.nativeEvent.isComposing) return;
    // In a field the keys are the field's, and what is open over the table has its own.
    const at = isTextField(event.target) ? null : cellAt(event.target, table.current);
    if (!at) return;
    const range = rangeNow();
    const { key, shiftKey } = event;
    const mod = isMac ? event.metaKey : event.ctrlKey;
    const others = event.altKey || (isMac ? event.ctrlKey : event.metaKey);
    const taken = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    const step = steps[key];
    if (step) {
      if (others || (shiftKey && isPickingRows)) return;
      const to = cellBeside(inOrder, (shiftKey && range?.to) || at, step, mod);
      if (!to) return;
      taken();
      if (!shiftKey) {
        clear();
        return focusCell(table.current, to);
      }
      const next = pick(range?.from ?? at, to);
      if (next) {
        placeOf(table.current, next.to)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      return;
    }
    if (key === "Escape") {
      if (!range) return;
      taken();
      return clear();
    }
    if (mod && !others && key.toLowerCase() === "z") {
      // In a Page the text would take back its own last change, which may be this View.
      if (!mayGoBack(queryClient, databaseId, shiftKey)) return;
      taken();
      return goBack(queryClient, databaseId, shiftKey);
    }
    const its = picked()!;
    if (mod && !others && !shiftKey) {
      const letter = key.toLowerCase();
      if (letter === "a" && !isPickingRows) {
        taken();
        const first = { row: rowIds[0]!, column: columns[0]!.id };
        focusCell(table.current, first, { preventScroll: true });
        pick(first, { row: rowIds.at(-1)!, column: columns.at(-1)!.id });
      } else if (letter === "d" && its.rowIds.length > 1) {
        taken();
        fill(its, "down");
      } else if (letter === "r" && its.columns.length > 1) {
        taken();
        fill(its, "right");
      }
      return;
    }
    // On some keyboards a letter needs AltGr, which reads as Ctrl and Alt.
    const isPlain = (!mod && !others) || event.getModifierState("AltGraph");
    if (!isPlain || isPickingRows) return;
    if (key === "Delete" || key === "Backspace") {
      taken();
      return empty(its);
    }
    const place = placeOf(table.current, at)?.querySelector<HTMLElement>("[data-value]");
    if (!place || !("typed" in place.dataset)) return;
    // Typing goes into the cell, in place of what is there.
    if (key === "F2" || (key.length === 1 && key !== " ")) {
      taken();
      clear();
      openValue(place.dataset["value"]!, key === "F2" ? null : { words: key });
    }
  };

  const startsRange = ({ shiftKey }: { shiftKey: boolean }, at: CellAt | null) =>
    shiftKey && !isPickingRows && at !== null && at.column !== titleColumn;
  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    isRanging.current = false;
    if (!mayPick || event.pointerType !== "mouse" || event.button !== 0) return;
    const at = isTextField(event.target) ? null : cellAt(event.target, table.current);
    // By its title a row is dragged, and with Shift rows are picked.
    if (!at || at.column === titleColumn || event.ctrlKey || event.metaKey || event.altKey) return;
    if (startsRange(event, at)) {
      const from = rangeNow()?.from ?? cellAt(document.activeElement, table.current) ?? at;
      isRanging.current = true;
      focusCell(table.current, from, { preventScroll: true });
      pick(from, at);
      return;
    }
    dragOver(at);
  };
  /** Picks the cells the pointer comes over, until it is let go. */
  const dragOver = (from: CellAt) => {
    const over = new AbortController();
    const on = { capture: true, signal: over.signal };
    const stop = () => {
      over.abort();
      useCellRange.setState({ isDrawn: false });
    };
    let last = from;
    document.addEventListener(
      "pointermove",
      ({ target, buttons }) => {
        if (buttons === 0) return stop();
        const to = cellAt(target, table.current);
        if (!to || (to.row === last.row && to.column === last.column)) return;
        last = to;
        if (!isRanging.current) focusCell(table.current, from, { preventScroll: true });
        isRanging.current = true;
        useCellRange.setState({ isDrawn: true });
        pick(from, to);
      },
      on,
    );
    for (const ends of ["pointerup", "pointercancel"]) {
      document.addEventListener(ends, stop, on);
    }
    // No words are marked meanwhile, and neither the row nor a link goes along.
    for (const starts of ["selectstart", "dragstart"]) {
      document.addEventListener(
        starts,
        (event) => {
          event.preventDefault();
          event.stopPropagation();
        },
        on,
      );
    }
  };

  const pressed = useEffectEvent((event: globalThis.PointerEvent) => {
    if (!(event.target instanceof Element) || event.target.closest(overTheTable)) return;
    if (!startsRange(event, cellAt(event.target, table.current))) clear();
  });
  const cameTo = useEffectEvent(({ target }: FocusEvent) => {
    const range = rangeNow();
    if (!range || !(target instanceof Element) || target.closest(overTheTable)) return;
    if (!placeOf(table.current, range.from)?.contains(target)) clear();
  });
  const onCopy = useEffectEvent((event: ClipboardEvent) => {
    const at = isOff || isTextField(document.activeElement) ? null : picked();
    if (!at || !event.clipboardData) return;
    // Words that are marked on the page are meant before the one cell with the focus.
    if (!rangeNow() && document.getSelection()?.isCollapsed === false) return;
    const { text, html } = onClipboard(copied(at));
    event.clipboardData.setData("text/plain", text);
    event.clipboardData.setData("text/html", html);
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "cut") empty(at);
  });
  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const at = isOff || isTextField(document.activeElement) ? null : picked();
    const source = at && event.clipboardData && fromClipboard(event.clipboardData);
    if (!at || !source) return;
    event.preventDefault();
    event.stopPropagation();
    paste(at, source);
  });
  useEffect(() => {
    const gone = new AbortController();
    const on = { capture: true, signal: gone.signal };
    document.addEventListener("pointerdown", (event) => pressed(event), on);
    document.addEventListener("focusin", (event) => cameTo(event), on);
    // Where nothing is marked the browser tells the page of them, not the cell.
    document.addEventListener("copy", (event) => onCopy(event), on);
    document.addEventListener("cut", (event) => onCopy(event), on);
    document.addEventListener("paste", (event) => onPaste(event), on);
    return () => gone.abort();
  }, []);

  return {
    inTable: {
      onKeyDown,
      onPointerDown,
      onMouseDown: (event) => {
        // The focus stays at the first cell, and no words are marked up to here.
        if (!isOff && startsRange(event, cellAt(event.target, table.current))) {
          event.preventDefault();
        }
      },
      onClickCapture: (event) => {
        if (!isRanging.current) return;
        isRanging.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
    bar: (
      <CellsBar
        {...{ viewId, inOrder, mayPick, picked, clear, empty, fill }}
        copy={(at) => {
          const { text, html } = onClipboard(copied(at));
          copyText(text, "cells", html);
        }}
      />
    ),
  };
}

const rangeIn = (range: CellRange | null, viewId: string) =>
  range?.viewId === viewId ? range : null;

/** How many cells are picked, and what is done with them; and the end of it once they are others. */
function CellsBar({
  viewId,
  inOrder,
  mayPick,
  picked,
  clear,
  copy,
  empty,
  fill,
}: {
  viewId: string;
  inOrder: CellsInOrder;
  mayPick: boolean;
  picked: () => PickedCells | null;
  clear: () => void;
  copy: (cells: PickedCells) => void;
  empty: (cells: PickedCells) => void;
  fill: (cells: PickedCells, to: "down" | "right") => void;
}) {
  const range = useCellRange((state) => rangeIn(state.range, viewId));
  const isDrawn = useCellRange((state) => state.isDrawn);
  // It holds for as long as the same rows and columns stand between its ends.
  const now = range && rangeOf(viewId, inOrder, range, mostInOneAct);
  const isOver =
    range !== null &&
    (!mayPick ||
      now?.rows.join() !== range.rows.join() ||
      now.columns.join() !== range.columns.join());
  const end = useEffectEvent(clear);
  useLayoutEffect(() => {
    if (isOver) end();
  }, [isOver]);
  useEffect(() => () => end(), []);
  const its = range && !isOver && !isDrawn ? picked() : null;
  if (!its) return null;
  const { rowIds, columns } = its;
  const acts = [
    { name: t("databases.cells.copy"), keys: formatChord("Mod+C", platform), run: () => copy(its) },
    rowIds.length > 1 &&
      columns.some(isFilledIn) && {
        name: t("databases.cells.fillDown"),
        keys: formatChord("Mod+D", platform),
        run: () => fill(its, "down"),
      },
    columns.slice(1).some(isFilledIn) && {
      name: t("databases.cells.fillRight"),
      keys: formatChord("Mod+R", platform),
      run: () => fill(its, "right"),
    },
    columns.some((property) => isFilledIn(property) && property.type !== "status") && {
      name: t("databases.cells.empty"),
      keys: formatChord("Delete", platform),
      run: () => empty(its),
    },
  ].filter((each) => each !== false);
  return (
    <FloatingBar
      label={t("databases.cells.bar")}
      count={t("databases.cells.count", { count: rowIds.length * columns.length })}
      clear={clear}
      // The first cell keeps the focus, and with it the keys.
      onMouseDown={(event) => event.preventDefault()}
    >
      <BarLine />
      {acts.map(({ name, keys, run }) => (
        <Button key={name} variant="ghost" size="sm" title={`${name} (${keys})`} onClick={run}>
          {name}
        </Button>
      ))}
    </FloatingBar>
  );
}
