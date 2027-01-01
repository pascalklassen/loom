// What a table and a list share as layouts of a View: rows one under the other, in Groups that
// fold, with sub-items under their rows, totals under them, and new ones typed at their end.
// Where a table has no room it is a list too, and the rows that are picked stay so.

import type { Page } from "@loom/contract";
import {
  freeName,
  groupOf,
  groupsFrom,
  parentProperties,
  propertiesOf,
  underOf,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Plus } from "lucide-react";
import { use } from "react";
import type { MenuOfChoices, TreeMenuItem } from "../shell/tree-menu.tsx";
import { inView } from "./at-view.ts";
import { canStartIn } from "./group-head.tsx";
import { groupItems } from "./group-items.ts";
import { standsByNothing, type AboutView, type Layout, type ToDraw } from "./layout.ts";
import { NoRows } from "./no-rows.tsx";
import { useSetupStays } from "./only-to-read.ts";
import { addProperty } from "./property-changes.ts";
import { RenamesRows } from "./rename-row.tsx";
import { partByPart } from "./rows-in-order.ts";
import { SelectsRows } from "./selected-rows.tsx";
import { ShowMoreRows } from "./show-more-rows.tsx";
import { OnPaper } from "./shown-rows.ts";
import { TotalLines } from "./table-totals.tsx";
import type { RowGroup } from "./use-row-groups.ts";
import { useTotals } from "./use-totals.ts";
import { ViewList, type InGroups } from "./view-list.tsx";
import { ViewTable } from "./view-table.tsx";

/** How its "…" says what puts sub-items under their rows. */
function subItemsSetting({
  page,
  database: { setup },
  view,
  change,
  queryClient,
}: AboutView): MenuOfChoices {
  const by = underOf(setup, view);
  const parents = parentProperties(setup, page.id);
  const name = freeName(t("databases.view.parent"), setup);
  const addParent = async () => {
    const made = await addProperty(queryClient, page.id, {
      name,
      type: "pages",
      linksTo: page.id,
      single: true,
      // Where a row stands says it already.
      view: undefined,
    });
    if (made) change({ under: made.property.id });
  };
  return {
    label: t("databases.view.subItems"),
    choices: [
      {
        label: t("databases.view.noSubItems"),
        picked: !by,
        run: () => change({ under: null }),
      },
      ...parents.map((property) => ({
        label: property.name,
        picked: property.id === by?.id,
        run: () => change({ under: property.id }),
      })),
      ...(parents.length === 0
        ? [{ label: t("databases.view.byNewProperty", { name }), run: () => void addParent() }]
        : []),
    ],
  };
}

function DrawLines({
  page,
  database,
  view,
  change,
  today,
  narrow,
  rows,
  shown,
  adding,
  panels,
  broken,
  none,
  isTile,
  hidesControls,
}: ToDraw) {
  const setupStays = useSetupStays();
  const onPaper = use(OnPaper);
  const { fitting, groups, nesting, lines, sub, unsure } = rows;
  const totals = useTotals({ view, database, fitting, unsure, today });
  // Without rows there is nothing to add up.
  const shownTotals = fitting.length > 0 || unsure ? totals : { ...totals, all: [] };
  const isList = narrow || view.layout === "list";
  const { startIn } = adding;
  /** After the rows, or those of a group, new ones are typed one after the other. */
  const addRows = (at: HTMLElement, group?: RowGroup) => {
    const seen = group?.shown ?? rows.shown;
    const nested = group ? group.lines : (lines ?? []);
    // Under the last one that is no sub-item, and has none that are still hidden.
    const isCut = (nested[seen.length]?.depth ?? 0) > 0;
    const tops = nested.slice(0, seen.length).filter(({ depth }) => depth === 0);
    const last = nesting ? tops.at(isCut ? -2 : -1)?.row : seen.at(-1);
    adding.typeNew(at, { atEnd: true, after: last?.id, column: group?.id });
  };
  const mayAddRows = startIn && !unsure && !rows.isNarrowed && !hidesControls && !onPaper;
  /** For a row's "…" where the View shows sub-items. A new one stands in the same group. */
  const subItemsOf = (row: Page, group?: RowGroup): TreeMenuItem[] => {
    if (!sub) return [];
    const mayHave = startIn && (!group || (groups && canStartIn(groups, group)));
    const startUnder = (parent: string) => {
      const at = inView(`[data-row="${parent}"] [data-row-more]`)!;
      if (group) adding.unfold(group.id);
      adding.typeNew(at, { parent, column: group?.id });
    };
    return sub.itemsOf(row, mayHave ? startUnder : null, !group);
  };
  const inGroups: InGroups = {
    view,
    change,
    groups,
    moves: rows.moves,
    startIn,
    addRows: mayAddRows ? addRows : null,
    naming: adding.naming,
    totals: shownTotals,
    sub,
    subItemsOf,
  };
  return (
    <>
      {isList && broken}
      <SelectsRows
        key={view.id}
        database={database}
        databaseId={page.id}
        viewId={view.id}
        rows={rows.listed}
      >
        <RenamesRows>
          {isList ? (
            <ViewList {...shown} {...inGroups} narrow={narrow} />
          ) : (
            <ViewTable
              {...shown}
              {...inGroups}
              databaseId={page.id}
              database={database}
              goesOn={rows.hidden}
              hidesControls={hidesControls}
              newRow={startIn && !unsure ? adding.values : null}
            />
          )}
        </RenamesRows>
      </SelectsRows>
      <NoRows why={none} isInset={!isList} />
      {/* A table has "+" after its last column; a list has no columns. */}
      {isList && !setupStays && !isTile && propertiesOf(database.setup).length === 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 self-start touch:-ml-3.5"
          aria-expanded={panels.isOpen(null)}
          onClick={(event) => panels.open(null, event.currentTarget)}
        >
          <Plus />
          {t("databases.setup.add")}
        </Button>
      )}
      {!groups && (
        <ShowMoreRows of={view.id} hidden={rows.hidden} atOnce={rows.atOnce} inLine={isList} />
      )}
      {isList && <TotalLines totals={shownTotals.all} />}
    </>
  );
}

export const listLayout: Layout = {
  stands: ({ setup, view }) => {
    const grouped = groupsFrom(setup, view);
    return {
      ...standsByNothing,
      isLaidOut: true,
      groups: grouped.by ? grouped : null,
      asks: grouped.by,
    };
  },
  through: partByPart,
  placeOfNew: (values, { stands: { groups } }) =>
    groups ? { column: groupOf(groups, values[groups.by.id]) } : {},
  settings: (of) => [
    ...groupItems(of, { label: t("databases.view.groupBy"), hasNone: true }),
    subItemsSetting(of),
  ],
  Draw: DrawLines,
};

export const tableLayout: Layout = { ...listLayout, hasCells: true };
