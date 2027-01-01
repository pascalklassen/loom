// A board as a layout of a View: with a column for each value, or one column where there is
// no room for more, or what could give it columns.

import type { Property } from "@loom/contract";
import { columnOfNew, columnProperties, columnsFrom, optionsOf } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { standsByNothing, type Layout, type ToDraw } from "./layout.ts";
import { NoRows } from "./no-rows.tsx";
import { NothingToGoBy } from "./nothing-to-go-by.tsx";
import { OneColumn } from "./one-column.tsx";
import { useSetupStays } from "./only-to-read.ts";
import { partByPart } from "./rows-in-order.ts";
import { ViewBoard } from "./view-board.tsx";

function DrawBoard(of: ToDraw) {
  const { page, database, view, change, narrow, rows, shown, panels, more, broken, none } = of;
  const setupStays = useSetupStays();
  const { setup } = database;
  const from = columnsFrom(setup, view);
  /** The values of a Choice are its columns, so one without any goes on to them. */
  const setUpColumns = (property: Property) => {
    if (property.type === "choice") panels.open(property, more.current!);
  };
  if (!from.by) {
    return (
      <NothingToGoBy
        {...{ layout: "board", setup, view, change, narrow }}
        databaseId={page.id}
        lost={from.lost}
        onAdded={setUpColumns}
      />
    );
  }
  const { by } = from;
  const board = { ...shown, columns: rows.columns, moves: rows.moves, by, view, change };
  return (
    <>
      {broken}
      {narrow ? (
        <OneColumn {...board} setUp={(at) => panels.open(by, at)} />
      ) : (
        <ViewBoard key={view.id} {...board} startIn={of.adding.startIn} />
      )}
      {!setupStays && optionsOf(by).length === 0 && (
        <Button variant="outline" className="self-start" onClick={() => setUpColumns(by)}>
          {t("databases.view.addValues", { property: by.name })}
        </Button>
      )}
      <NoRows why={none} />
    </>
  );
}

export const boardLayout: Layout = {
  stands: ({ setup, view }) => {
    const { by } = columnsFrom(setup, view);
    return { ...standsByNothing, isLaidOut: by !== null, columns: by };
  },
  through: partByPart,
  placeOfNew: (values, { stands: { columns: by }, narrow, rows }) => {
    if (!by) return {};
    // Where one column shows, that is the one, and none is folded.
    const column = narrow ? rows.columns.picked?.id : undefined;
    return { column: column ?? columnOfNew(by, values), staysFolded: narrow };
  },
  settings: ({ database: { setup }, view, change }) => {
    const { by } = columnsFrom(setup, view);
    const properties = columnProperties(setup);
    if (properties.length === 0) return [];
    return [
      {
        label: t("databases.view.columnsFrom"),
        choices: properties.map(({ id, name }) => ({
          label: name,
          picked: id === by?.id,
          run: () => change({ by: id }),
        })),
      },
    ];
  },
  Draw: DrawBoard,
};
