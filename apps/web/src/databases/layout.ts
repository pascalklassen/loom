// The seam between a View and its layout. ViewFrame has what all of them share: which rows
// there are, the line over them with its "…", and how a new one is made. What only one layout
// knows is in its own module, and layouts.ts has them all.

import type { Day, Page, Property, RowColour, RowValues } from "@loom/contract";
import type { GivenValues, GroupedBy } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import type { ComponentType, ReactNode, RefObject } from "react";
import type { TreeMenuItem, TreeMenuLine } from "../shell/tree-menu.tsx";
import type { OpenDatabase } from "./database-query.ts";
import type { PropertyPanels } from "./property-panel.tsx";
import type { WayThrough } from "./rows-in-order.ts";
import type { NewRows } from "./use-adding-rows.ts";
import type { RowOrder } from "./use-row-order.ts";
import type { RowsOfView } from "./use-view-rows.ts";
import type { ViewHandle } from "./view-changes.ts";
import type { DrawnTile } from "./view-dashboard.tsx";

/** What the rows of a View stand by. */
export interface Stands {
  /** It has a place for its rows: a board without columns has none, nor has a chart. */
  isLaidOut: boolean;
  /** Its rows stand one under the other in these Groups. */
  groups: GroupedBy | null;
  /** They stand in columns, one for each value of this. */
  columns: Property | null;
  /** They stand on the days this gives, */
  on: Property | null;
  /** and go on until those of this one. */
  until: Property | null;
  /** While a Formula has no value of this yet, there is no telling what to draw. */
  asks: Property | null;
}

export const standsByNothing: Stands = {
  isLaidOut: false,
  groups: null,
  columns: null,
  on: null,
  until: null,
  asks: null,
};

/** A View, and where it stands now. */
export interface AboutView extends ViewHandle {
  /** The Database's Page. */
  page: Page;
  database: OpenDatabase;
  /** All there are. */
  pages: readonly Page[];
  stands: Stands;
  today: Day;
  /** There is room for one column only. */
  narrow: boolean;
  /** Whether a chart shows its numbers in place of the drawing: for whoever looks now alone. */
  asTable: boolean;
  showAsTable: (asTable: boolean) => void;
  queryClient: QueryClient;
  router: AnyRouter;
}

/** Where New has a place for a row. */
export interface NewPlace {
  /** On a board the column, else the Group. */
  column?: string | undefined;
  /** That one stays as it is. Else it folds open. */
  staysFolded?: boolean;
  /** On a calendar and a timeline: the day, which shows then. */
  day?: Day | undefined;
}

/** What most layouts draw of their rows. */
export interface ShownRows {
  /** What it is called, for a screen reader. */
  label: string;
  rows: readonly Page[];
  /** The Properties the View shows, in its order. */
  properties: readonly Property[];
  valuesOf: (rowId: string) => RowValues;
  /** Whether a Formula has no value yet, for any row. */
  waits: (propertyId: string) => boolean;
  /** The colour a rule of the View gives a row. */
  colourOf: (rowId: string) => RowColour | null;
  /** Which rows fit isn't known yet, so none show and none are counted. */
  unsure: boolean;
  today: Day;
  order: RowOrder;
}

/** All a layout has to draw a View. */
export interface ToDraw extends AboutView {
  rows: RowsOfView;
  shown: ShownRows;
  adding: NewRows;
  /** It stands in a Page's text. */
  inPage: boolean;
  /** It is a tile of a dashboard, where nothing is set up. */
  isTile: boolean;
  /** Of the line over the rows only "…" is left. */
  hidesControls: boolean;
  /** A filter leaves some of the Database's rows out. */
  isFiltered: boolean;
  /** Why no row shows, in words. Null while some do, or as long as it isn't slow to say. */
  none: string | null;
  /** The Formulas it shows that don't work any more, for a layout whose columns don't say so. */
  broken: ReactNode;
  panels: PropertyPanels;
  /** Its "…", where a panel stands that nothing else was pressed for. */
  more: RefObject<HTMLButtonElement | null>;
  /** Draws another View of the Database as a tile of this one. */
  drawTile: (tile: DrawnTile) => ReactNode;
}

export interface Layout {
  stands: (of: Pick<AboutView, "view" | "pages"> & Pick<OpenDatabase, "setup">) => Stands;
  /** How its rows are gone through one after the other, from where one is open beside them. */
  through: WayThrough;
  /** Where New puts a row that holds these values. Without it, a row has no place of its own. */
  placeOfNew?: (
    values: GivenValues,
    of: Pick<AboutView, "view" | "stands" | "today" | "narrow"> & { rows: RowsOfView },
  ) => NewPlace;
  /** What its "…" has to set it up. */
  settings?: (of: AboutView) => TreeMenuLine[];
  /** What its "…" has for whoever only looks. */
  looks?: (of: AboutView) => TreeMenuItem[];
  /** How many rows show at first, where that is fewer than usual. */
  atOnce?: number;
  /** Its rows stand side by side, as cards do. */
  isAcross?: true;
  /** A value is changed where it stands, so Tab goes on to one from a new row's title. */
  hasCells?: true;
  /** It draws no row, and no Total by itself, that a rule could give a colour. */
  hasNoColours?: true;
  Draw: ComponentType<ToDraw>;
}
