// The row the person is at stays where it was, though what they just changed may have
// it sorted elsewhere or fit the View no more. It goes once they are at another row or
// anywhere else on the page. Menus, panels and toasts are over the page, and count as
// where they were opened, and a row beside its list as its place there.

import type { Page } from "@loom/contract";
import { withStaying, type Staying } from "@loom/databases";
import { useEffect, useEffectEvent, useState } from "react";
import { isInView } from "./at-view.ts";
import { rowBesideOf } from "./rows-beside.ts";
import type { KeepInSight } from "./use-moving-rows.ts";

/** Marks a row, whatever it is drawn as. */
export const rowMark = (rowId: string) => ({ "data-row": rowId });

/** The row that is drawn at a place on the screen, within `inside`. */
export function rowUnder(inside: Element, x: number, y: number): string | null {
  const row = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-row]");
  return row && inside.contains(row) ? row.dataset["row"]! : null;
}

const overThePage =
  "[role=dialog], [role=menu], [role=listbox], [data-radix-popper-content-wrapper], [data-radix-focus-guard], [data-sonner-toaster]";

/** The same with one of them back where it stood before. */
const backAmong = (ids: readonly string[], id: string, before: readonly string[]): string[] =>
  withStaying(
    ids.map((each) => ({ id: each })),
    { id, among: before },
    { id },
  ).map((each) => each.id);

export function useStayingRow(
  fitting: readonly Page[],
  /** All of the Database's. */
  all: readonly Page[],
  /** It is of one View alone. */
  viewId: string,
): {
  rows: Page[];
  /** The person is at this new row, which stands on top or right after another, under those they typed just before it. */
  stayNew: (id: string, after?: string) => void;
  /** The person moved a row. They are at it now if it holds something else there, in a sorted View too. */
  keep: KeepInSight;
  /** The row they are at. */
  staying: string | undefined;
  /** The new rows they typed one after the other, with that one the last. */
  typed: readonly string[];
} {
  const [kept, setStaying] = useState<(Staying & { viewId: string; typed?: string[] }) | null>(
    null,
  );
  const staying = kept?.viewId === viewId ? kept : null;
  const typed = staying?.typed ?? [];
  const rows = (staying ? [...typed.filter((id) => id !== staying.id), staying.id] : []).reduce(
    (now, id) =>
      withStaying(
        now,
        { id, among: staying!.among },
        all.find((row) => row.id === id),
      ),
    [...fitting],
  );
  const ids = rows.map(({ id }) => id);

  const cameTo = useEffectEvent((target: EventTarget | null) => {
    if (!(target instanceof Element) || target === document.body) return;
    if (target === document.documentElement) return;
    const over = target.closest(overThePage);
    // A row that is open in the center is one, and the person is at that row in it.
    if (over && rowBesideOf(over) === undefined) return;
    const drawn = target.closest<HTMLElement>("[data-row]");
    // The same row in another View isn't this one's.
    const id = drawn && isInView(drawn, viewId) ? drawn.dataset["row"] : rowBesideOf(target);
    if (id === staying?.id) return;
    // The next one is typed under them.
    if (target.closest("[data-new-title]") && isInView(target, viewId)) return;
    setStaying(id && ids.includes(id) ? { viewId, id, among: ids } : null);
  });
  useEffect(() => {
    const over = new AbortController();
    const on = { capture: true, signal: over.signal };
    // A press ends as a click: rows that moved under it before would be clicked instead.
    let pressing = false;
    document.addEventListener("pointerdown", () => (pressing = true), on);
    document.addEventListener("click", ({ target }) => cameTo(target), on);
    // What was dropped may be drawn anew elsewhere, and then its drag ends without a word.
    for (const end of ["pointerup", "pointercancel", "dragend", "drop"]) {
      document.addEventListener(end, () => (pressing = false), on);
    }
    document.addEventListener("focusin", ({ target }) => !pressing && cameTo(target), on);
    return () => over.abort();
  }, []);
  return {
    rows,
    stayNew: (id, after) =>
      setStaying((now) => {
        const above = now?.viewId === viewId ? (now.typed ?? []) : [];
        const newest = [...above, id];
        const others = ids.filter((each) => !newest.includes(each));
        const at = after === undefined ? 0 : others.indexOf(after) + 1;
        return { viewId, id, typed: newest, among: others.toSpliced(at, 0, ...newest) };
      }),
    keep: (id, { to, holds }) => {
      const others = ids.filter((each) => each !== id);
      const at = to && others.indexOf(to.beside) + (to.edge === "after" ? 1 : 0);
      const among = at === undefined ? ids : others.toSpliced(at, 0, id);
      setStaying((now) => {
        if (holds) return { viewId, id, among };
        // Its place alone is no reason for it not to fit, so whoever is at another row still is.
        return now?.viewId === viewId ? { ...now, among } : now;
      });
      return () =>
        setStaying((now) => {
          if (now?.viewId !== viewId) return now;
          if (holds && now.id === id) return null;
          return { ...now, among: backAmong(now.among, id, ids) };
        });
    },
    staying: staying?.id,
    typed,
  };
}
