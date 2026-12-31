// The groups of a table with the rows that show in each: twenty at first. Which of them
// are folded is the View's own. They stand in a list too, where a table has no room.

import type { Day, DatabaseSetup, Page, RowValues, StoredValue, View } from "@loom/contract";
import {
  groupNamed,
  groupOf,
  groupsOf,
  groupsToPutInto,
  optionOf,
  type GroupedBy,
  type NamedGroup,
} from "@loom/databases";
import type { Option } from "@loom/contract";
import { useMemo, useState } from "react";
import { usePageNames } from "../pages/linked.ts";
import { useShownRows } from "./shown-rows.ts";
import { cardsOf } from "./use-board-columns.ts";

/** How many rows of a group show at first, and how many more each time. */
export const groupRowsAtOnce = 20;

export interface RowGroup extends NamedGroup {
  /** What it stands for, where that is one of a Status's or a Choice's values. */
  option: Option | null;
  isFolded: boolean;
  /** Its rows as they stand, with the one the person is at. */
  rows: Page[];
  /** Those that show. */
  shown: Page[];
  /** The ids of the others. */
  hidden: string[];
  /** Its rows that fit the View, which are counted and totalled. */
  fitting: readonly Page[];
}

export interface RowGroups {
  from: GroupedBy;
  all: RowGroup[];
  /** Those a row can be put into, also some without rows. */
  into: NamedGroup[];
  /** The row the person is at stands in the group of this value from now on. */
  hold: (id: string, value: StoredValue | null) => void;
}

export function useRowGroups({
  view,
  setup,
  from,
  rows,
  fitting,
  valuesOf,
  today,
  atOnce,
  staying,
  typed,
  newIn,
}: {
  view: View;
  setup: DatabaseSetup;
  /** Null where the View has no groups. */
  from: GroupedBy | null;
  /** All that stand in the View, in its order. */
  rows: readonly Page[];
  /** Those that fit it. */
  fitting: readonly Page[];
  valuesOf: (rowId: string) => RowValues;
  today: Day;
  atOnce: number;
  /** The row the person is at. */
  staying: string | undefined;
  /** The new rows they typed just now, which show however many they are. */
  typed: readonly string[];
  /** The group a new row gets its title in, which is there for it. */
  newIn: string | undefined;
}): RowGroups | null {
  const titleOf = usePageNames();
  const most = useShownRows((state) => state.most);
  /** That row stays in its group too, whatever is done to its value, until they are elsewhere. */
  const [held, setHeld] = useState<{ id: string; by: string; value: StoredValue | null } | null>(
    null,
  );
  const by = from?.by.id;
  const isHeld = held?.id === staying && held?.by === by;
  /** What rows held as they last showed: the press that has the person at one may change it too. */
  const [shownWith, setShownWith] = useState(() => valuesOf);
  if (shownWith !== valuesOf) setShownWith(() => valuesOf);
  if (by !== undefined && staying !== undefined && !isHeld) {
    setHeld({ id: staying, by, value: shownWith(staying)[by] ?? null });
  } else if (held && (staying === undefined || by === undefined)) setHeld(null);
  const byGroup = useMemo(
    () => from && Map.groupBy(fitting, ({ id }) => groupOf(from, valuesOf(id)[from.by.id] ?? null)),
    [from, fitting, valuesOf],
  );
  if (!from) return null;
  const heldValues = (id: string): RowValues =>
    held && isHeld && held.id === id
      ? { ...valuesOf(id), [from.by.id]: held.value as StoredValue }
      : valuesOf(id);
  const around = { today, titleOf };
  const there = groupsOf(rows, from, { valuesOf: heldValues, setup, view, ...around });
  if (newIn !== undefined && !there.some(({ id }) => id === newIn)) {
    there.unshift({ ...groupNamed(from, newIn, around), rows: [] });
  }
  return {
    from,
    into: groupsToPutInto(from, there),
    hold: (id, value) => setHeld({ id, by: from.by.id, value }),
    all: there.map((group): RowGroup => {
      const first = most[cardsOf(view.id, group.id)] ?? atOnce;
      const shows = ({ id }: Page, index: number) =>
        index < first || id === staying || typed.includes(id);
      return {
        ...group,
        option: optionOf(from.by, group.id) ?? null,
        isFolded: view.folded.includes(group.id),
        shown: group.rows.filter(shows),
        hidden: group.rows.flatMap((row, index) => (shows(row, index) ? [] : [row.id])),
        fitting: byGroup?.get(group.id) ?? [],
      };
    }),
  };
}
