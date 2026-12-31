// The sub-items of a table or a list: each stands under the row that its Property links to,
// and a row that has some folds them away. A row goes under another one, or out from under
// it, by dragging it there, from its "…" and by Alt+→ and Alt+←.

import { type BesidePage, type Page, type Property, type RowValues } from "@loom/contract";
import { isUnder, nested, parentIn, type Nested } from "@loom/databases";
import { t } from "@loom/language";
import { useQueryClient } from "@tanstack/react-query";
import { use } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import { inView, partWithFocus } from "./at-view.ts";
import { setValue } from "./database-query.ts";
import { useFoldedRows } from "./folded-rows.ts";
import { RowsBeside } from "./rows-beside.ts";
import { useFocusAfter } from "./use-drag-order.tsx";

const platform = detectPlatform();
const none: readonly string[] = [];

/** Puts rows that stand together in order, each followed by its sub-items. */
export type Nest = (rows: readonly Page[]) => Nested<Page>[];

export interface Nesting {
  /** What says under which row each one stands. */
  by: Property;
  parentOf: (rowId: string) => string | null;
  /** Without those of a folded row. */
  nest: Nest;
  /** The same as they are gone through beside their list: one that is open there is never folded away. */
  nestToGoThrough: Nest;
  fold: (rowId: string, isFolded: boolean) => void;
}

/** Null where the View shows no sub-items. */
export function useNesting({
  viewId,
  by,
  valuesOf,
  allOpen,
}: {
  viewId: string;
  by: Property | null;
  valuesOf: (rowId: string) => RowValues;
  /** None is folded, whatever the person folded: on paper, or while rows are looked for. */
  allOpen: boolean;
}): Nesting | null {
  const folded = useFoldedRows((state) => state.folded[viewId] ?? none);
  const { fold } = useFoldedRows.getState();
  const shown = use(RowsBeside)?.shown;
  if (!by) return null;
  const parentOf = (rowId: string) => parentIn(by, valuesOf(rowId));
  const isFolded = (rowId: string) => !allOpen && folded.includes(rowId);
  return {
    by,
    parentOf,
    nest: (rows) => nested(rows, { parentOf, isFolded }),
    nestToGoThrough: (rows) =>
      nested(rows, {
        parentOf,
        isFolded: (rowId) =>
          isFolded(rowId) && !(shown && shown !== rowId && isUnder(shown, rowId, parentOf)),
      }),
    fold: (rowId, isToFold) => fold(viewId, rowId, isToFold),
  };
}

/** Where rows stand under each other now, and the ways to another place. */
export interface SubItems {
  placeOf: (rowId: string) => Nested<Page> | undefined;
  /** Whether any row here has a sub-item: then each leaves room for the arrow that folds. */
  isDeep: boolean;
  by: Property;
  fold: Nesting["fold"];
  /** Those a row stands beside, under the same one. */
  siblingsOf: (rowId: string) => string[];
  /** Whether a row stands somewhere under another one here, or is that one. */
  isWithin: (rowId: string, other: string) => boolean;
  /**
   * What it holds there once it stands beside this one, or with null by itself; undefined
   * where that is as it is.
   */
  valueBeside: (rowId: string, beside: string | null) => string[] | null | undefined;
  stay: (id: string, to?: BesidePage) => void;
  goUnder: (rowId: string) => void;
  goOut: (rowId: string) => void;
  /** For a row's "…". */
  itemsOf: (
    row: Page,
    start: ((rowId: string) => void) | null,
    withKeys: boolean,
  ) => TreeMenuItem[];
}

export function useSubItems({
  nesting,
  lines,
  isSorted,
  stay,
}: {
  nesting: Nesting | null;
  /** The rows of the View as they stand: all of them, or group by group. */
  lines: readonly (readonly Nested<Page>[])[];
  isSorted: boolean;
  /** The row stays where the person put it, and is the one they are at. */
  stay: (id: string, to?: BesidePage) => void;
}): SubItems | null {
  const queryClient = useQueryClient();
  // Where a row goes one step in, the order may be the same.
  const focusAfter = useFocusAfter(
    nesting ? lines.flat().map(({ row, parent }) => `${row.id}<${parent}`) : [],
  );
  if (!nesting) return null;
  const { by, parentOf, fold } = nesting;
  const places = new Map(lines.flat().map((line) => [line.row.id, line]));
  const placeOf = (rowId: string) => places.get(rowId);
  const siblingsOf = (rowId: string) => {
    const parent = placeOf(rowId)?.parent;
    const among = lines.find((some) => some.some(({ row }) => row.id === rowId)) ?? [];
    return among.filter((line) => line.parent === parent).map(({ row }) => row.id);
  };
  const above = (rowId: string) => {
    const siblings = siblingsOf(rowId);
    const before = siblings[siblings.indexOf(rowId) - 1];
    return before === undefined ? null : placeOf(before)!.row;
  };
  const over = (rowId: string) => {
    const parent = placeOf(rowId)?.parent;
    return parent == null ? null : placeOf(parent)!.row;
  };
  const put = (rowId: string, value: string[] | null, to?: BesidePage) => {
    const row = placeOf(rowId)!.row;
    const had = partWithFocus();
    focusAfter(() => inView(`[data-row="${rowId}"]`)?.querySelector<HTMLElement>(had));
    stay(rowId, to);
    void setValue(queryClient, row, by, value, to);
  };
  const goUnder = (rowId: string) => {
    const parent = above(rowId);
    if (!parent) return;
    // It would go out of sight.
    fold(parent.id, false);
    put(rowId, [parent.id]);
  };
  const goOut = (rowId: string) => {
    const parent = over(rowId);
    if (!parent) return;
    const next = parentOf(parent.id);
    put(
      rowId,
      next === null ? null : [next],
      isSorted ? undefined : { beside: parent.id, edge: "after" },
    );
  };
  const isWithin = (rowId: string, other: string) => {
    for (let at: string | null = rowId; at !== null; at = placeOf(at)?.parent ?? null) {
      if (at === other) return true;
    }
    return false;
  };
  return {
    by,
    stay,
    placeOf,
    isDeep: [...places.values()].some(({ holds }) => holds > 0),
    fold,
    siblingsOf,
    isWithin,
    valueBeside: (rowId, beside) => {
      const parent = beside === null ? null : (placeOf(beside)?.parent ?? null);
      if (parent === (placeOf(rowId)?.parent ?? null)) return undefined;
      return parent === null ? null : [parent];
    },
    goUnder,
    goOut,
    itemsOf: (row, start, withKeys) => {
      return [
        ...(start
          ? [
              {
                label: t("databases.view.newSubItem"),
                separated: true,
                run: () => {
                  fold(row.id, false);
                  start(row.id);
                },
              },
            ]
          : []),
        {
          label: t("databases.view.goUnder"),
          separated: !start,
          withheld: above(row.id) ? null : t("databases.view.noneAbove"),
          ...(withKeys ? { keys: formatChord("Alt+ArrowRight", platform) } : {}),
          run: () => goUnder(row.id),
        },
        {
          label: t("databases.view.goOut"),
          withheld: over(row.id) ? null : t("databases.view.underNone"),
          ...(withKeys ? { keys: formatChord("Alt+ArrowLeft", platform) } : {}),
          run: () => goOut(row.id),
        },
      ];
    },
  };
}
