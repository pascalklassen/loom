// A View of a Database: those of its rows that fit it, in its order, laid out as it says
// where there is room, and as a list where there isn't, or what they come to as figures or
// a chart. Over them are Filter,
// Sort, "…" and New. It takes the View and the way to change it, and never asks where
// that is kept, so that one in a Page's text can plug in too.

import {
  everyTemplateOf,
  cardSizes,
  chartKinds,
  groupSteps,
  pageTitle,
  rowsIn,
  templatesOf,
  calendarSteps,
  firstDay,
  rowOpenings,
  timelineSteps,
  viewLayouts,
  type Day,
  type Page,
  type Property,
  type RowColour,
  type RowOpening,
  type RowValues,
  type View,
} from "@loom/contract";
import {
  chartName,
  colourIn,
  columnOfNew,
  columnProperties,
  columnsFrom,
  conditionsOf,
  dayProperties,
  freeName,
  daysFrom,
  hasDays,
  hasGroups,
  hasTotals,
  isInLines,
  groupNamed,
  groupOf,
  groupProperties,
  groupsFrom,
  holdsValues,
  isDaySettable,
  layoutName,
  layoutSet,
  newGroups,
  openingOf,
  openingSet,
  opensRows,
  optionsOf,
  parentProperties,
  propertiesOf,
  rowsOf,
  shownIn,
  sortsOf,
  stepName,
  titleNameOf,
  underOf,
  untilOf,
  waitsOf,
  isDone,
  valueInColumn,
  valueOfNew,
  valuesOverTemplate,
  withTitle,
  type GivenValues,
  type ThisPage,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Ellipsis, Plus } from "lucide-react";
import { use, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { openToday, useDailyNotes } from "../daily-notes/daily-notes-query.ts";
import { usePages } from "../pages/pages-query.ts";
import {
  TreeDropdownItems,
  type MenuOfChoices,
  type TreeMenuItem,
  type TreeMenuLine,
} from "../shell/tree-menu.tsx";
import { inView, tellsWhereOneIs, viewMark } from "./at-view.ts";
import { BrokenLines, useBroken } from "./broken-formula.tsx";
import { type OpenDatabase } from "./database-query.ts";
import { makeRow } from "./row-changes.ts";
import { dueDateChoices } from "./due-date.ts";
import { dependencyItems } from "./waits.ts";
import { useFindRows, useFoundRows, useTyped } from "./find-rows.tsx";
import { canStartIn } from "./group-head.tsx";
import { LayoutSign } from "./layout-signs.tsx";
import { NewRowButton } from "./new-row-button.tsx";
import { titleOf, type Naming } from "./new-row.tsx";
import { NothingToGoBy } from "./nothing-to-go-by.tsx";
import { OneColumn } from "./one-column.tsx";
import { OnlyToRead, useSetupStays } from "./only-to-read.ts";
import { addProperty } from "./property-changes.ts";
import { RenamesRows } from "./rename-row.tsx";
import { OpeningSign } from "./opening-sign.tsx";
import { usePropertyPanel } from "./property-panel.tsx";
import { discardUnwritten } from "./new-rows.ts";
import { useOpenRow } from "./row-link.tsx";
import { RowsOpen, useTellOpening } from "./rows-beside.ts";
import { SelectsRows } from "./selected-rows.tsx";
import { ShowMoreRows, useMost } from "./show-more-rows.tsx";
import { OnPaper, useShownRows } from "./shown-rows.ts";
import { cardsOf, useBoardColumns } from "./use-board-columns.ts";
import { ColoursPanel } from "./colours-panel.tsx";
import { QuickEntryPanel } from "./quick-entry-panel.tsx";
import { AddSprintsPanel } from "./add-sprints-panel.tsx";
import { sprintItems } from "./sprints.ts";
import { useCardMoves } from "./use-card-moves.ts";
import { pageLink } from "../shell/links.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { inSight, RoomContext, useRoom } from "./use-room.ts";
import { useRowOrder, type RowOrder } from "./use-row-order.ts";
import { groupRowsAtOnce, useRowGroups, type RowGroup } from "./use-row-groups.ts";
import { useRowsInOrder } from "./use-rows-in-order.ts";
import { useStayingRow } from "./use-staying-row.ts";
import { useNesting, useSubItems } from "./use-sub-items.ts";
import { TotalLines } from "./table-totals.tsx";
import { useTotals } from "./use-totals.ts";
import {
  openValue,
  valueSpot,
  valuesTogether,
  type TypedAhead,
} from "./values/from-value-to-value.ts";
import { ViewBoard } from "./view-board.tsx";
import { dayAt, dayOfNew, ViewCalendar } from "./view-calendar.tsx";
import type { ViewHandle } from "./view-changes.ts";
import { ViewChart } from "./view-chart.tsx";
import { ViewDashboard, type DrawnTile } from "./view-dashboard.tsx";
import { blockOf, blocksFor, ViewCustom } from "./view-custom.tsx";
import { ViewFeed } from "./view-feed.tsx";
import { ViewFigures } from "./view-figures.tsx";
import { ViewGalleryCards } from "./view-gallery.tsx";
import { ViewList } from "./view-list.tsx";
import { FilterButton, SortButton, TotalsPanel } from "./view-panels.tsx";
import type { ViewTabs } from "./view-pills.tsx";
import { ViewTable } from "./view-table.tsx";
import { dayOfNewIn, ViewTimeline } from "./view-timeline.tsx";

/** How many rows show at first, and how many more each time: in a Page the text goes on under them. */
const rowsAtOnce = 50;
const rowsAtOnceInPage = 10;

/**
 * "…" by itself, over the end of the rows and what stands above them: under the pointer, with
 * the focus and while its menu is open. Under touch it always shows, and has a line of its own.
 */
const alone =
  "pointer-events-none absolute right-0 bottom-full z-30 flex rounded-lg bg-background opacity-0 group-focus-within/view:pointer-events-auto group-focus-within/view:opacity-100 group-hover/view:pointer-events-auto group-hover/view:opacity-100 has-data-[state=open]:pointer-events-auto has-data-[state=open]:opacity-100 touch:pointer-events-auto touch:static touch:opacity-100";

/** What a View has of its own where it stands in another Page's text. */
export interface InPage {
  /** That Page: a filter can ask for links to it. */
  page: ThisPage;
  /** The way to the Database's own page: beside its "…", and in it where there is no room for that. */
  open: { button: ReactNode; item: TreeMenuItem };
  /** Under the Views, how it is set up, where Filter and Sort can't be opened. */
  said?: ReactNode;
  /** What else its "…" has. */
  items: readonly TreeMenuItem[];
  /** Whether only the rows show: of the line over them "…" is left, which comes with the pointer. */
  hidesControls: boolean;
}

/** What a View has of its own as a tile of a dashboard. */
interface OnDashboard extends Pick<DrawnTile, "name" | "items"> {
  /** The dashboard, whose filter counts here too. */
  view: View;
  /** The rows that fit that one. */
  rows: readonly Page[];
  /** Which those are isn't known yet. */
  unsure: boolean;
  /** The Page in whose text the dashboard stands. */
  page: ThisPage | undefined;
}

/** What a table and a list draw. */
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

export function ViewFrame({
  page,
  database,
  view,
  change,
  today,
  mayAdd,
  tabs,
  inPage,
  tile,
}: ViewHandle & {
  /** The Database's Page. */
  page: Page;
  database: OpenDatabase;
  today: Day;
  /** Whether it takes new rows. */
  mayAdd: boolean;
  /** The Views it is one of, to go to another. A tile has none. */
  tabs?: ViewTabs;
  /** In a Page's text. */
  inPage?: InPage;
  /** On a dashboard. */
  tile?: OnDashboard;
}) {
  const onlyToRead = use(OnlyToRead);
  const setupStays = useSetupStays();
  const onPaper = use(OnPaper);
  const thisPage = inPage?.page;
  // Each row of a feed has a text of its own to draw.
  const atOnce = inPage || tile || view.layout === "feed" ? rowsAtOnceInPage : rowsAtOnce;
  const inGroupAtOnce = inPage || tile ? rowsAtOnceInPage : groupRowsAtOnce;
  const queryClient = useQueryClient();
  const router = useRouter();
  const keepsDailyNotes = useDailyNotes()?.databaseId === page.id;
  const { ref, narrow, cut, tight, tell } = useRoom(tile !== undefined);
  const room = useMemo(() => ({ cut, tight, tell }), [cut, tight, tell]);
  // One that is only read says how it is set up, so it keeps that line.
  const hidesControls = inPage?.hidesControls === true && !onlyToRead;
  const pages = usePages();
  const { setup, valuesOf, waits } = database;
  const all = useMemo(() => rowsIn(pages ?? [], page), [pages, page]);
  // Which rows fit isn't known while a Formula it asks for waits; how they are sorted can come later.
  const isBoard = view.layout === "board";
  const isCalendar = view.layout === "calendar";
  const isFigures = view.layout === "figures";
  const isChart = view.layout === "chart";
  const isTimeline = view.layout === "timeline";
  const isGallery = view.layout === "gallery";
  const isFeed = view.layout === "feed";
  const isDashboard = view.layout === "dashboard";
  const isCustom = view.layout === "custom";
  const drawingBlock = blockOf(view, pages ?? []);
  const isTable = view.layout === "table";
  /** One row under the other. Where a table has no room it is a list too. */
  const inLines = isInLines(view.layout);
  const isList = inLines && (narrow || !isTable);
  const grouped = useMemo(() => groupsFrom(setup, view), [setup, view]);
  const groupedBy = inLines && grouped.by ? grouped : null;
  const unsure =
    tile?.unsure ||
    conditionsOf(setup, view).some(({ property }) => waits(property)) ||
    (hasGroups(view.layout) && grouped.by !== null && waits(grouped.by.id));
  const tileRows = tile?.rows;
  const inFilter = useMemo(() => {
    if (unsure) return [];
    const sorts = view.sorts.filter(({ property }) => !waits(property));
    const among = tileRows ?? all;
    return rowsOf(among, { setup, view: { ...view, sorts }, valuesOf, today, page: thisPage });
  }, [all, tileRows, setup, view, valuesOf, waits, unsure, today, thisPage]);
  const more = useRef<HTMLButtonElement>(null);
  // Figures and a chart show no rows to find, and a dashboard's tiles have no room to look.
  const finds = !isFigures && !isChart && !isDashboard && !tile && !onlyToRead;
  const typedNow = useTyped(view.id);
  const typed = finds ? typedNow : null;
  const says = useMemo(() => {
    const also = [view.by, view.on, view.groups?.property, view.timeline.until];
    const shown = shownIn(setup, view);
    return [
      ...shown,
      ...propertiesOf(setup).filter((each) => also.includes(each.id) && !shown.includes(each)),
    ];
  }, [setup, view]);
  const fitting = useFoundRows(inFilter, { typed, properties: says, valuesOf, today });
  const isNarrowed = typed !== null && typed.trim() !== "";
  const findRows = useFindRows({
    viewId: view.id,
    typed,
    found: fitting.length,
    narrow: narrow || tight || hidesControls,
    more,
  });
  const slow = useAfter(unsure, spinnerAfterMs);
  const daysWait = hasDays(view.layout) && view.on !== null && waits(view.on);
  const slowDays = useAfter(daysWait, spinnerAfterMs);
  const {
    rows: listed,
    stayNew,
    keep,
    staying,
    typed: typedRows,
  } = useStayingRow(fitting, all, view.id);
  const nesting = useNesting({
    viewId: view.id,
    by: underOf(setup, view),
    valuesOf,
    allOpen: onPaper || isNarrowed,
  });
  const lines = nesting && !groupedBy ? nesting.nest(listed) : null;
  /** Those that stand in no groups, as they are drawn. */
  const standing = lines ? lines.map(({ row }) => row) : listed;
  const most = useMost(view.id, atOnce);
  const rows = standing.slice(0, most);
  const isSorted = sortsOf(setup, view).length > 0;
  const next = standing[most]?.id ?? null;
  const from = columnsFrom(setup, view);
  const by = isBoard ? from.by : null;
  const fromDays = daysFrom(setup, view);
  const on = hasDays(view.layout) ? fromDays.on : null;
  const until = isTimeline ? untilOf(setup, view) : null;
  /** What it goes by is there, so it has a place for its rows. */
  const isLaidOut =
    inLines || isGallery || isFeed || drawingBlock !== undefined || by !== null || on !== null;
  // The column a card stands in says that value, and so does the day a row stands on; nothing
  // is pressed where it is only read.
  const properties = shownIn(setup, view).filter(
    (property) =>
      property.id !== by?.id &&
      property.id !== on?.id &&
      property.id !== until?.id &&
      (!onlyToRead || holdsValues(property)),
  );
  const opens = openingOf(view);
  const setOpening = (to: RowOpening) => {
    if (to !== opens) change(openingSet(view, to));
  };
  useTellOpening(view.id, {
    view: view.name,
    opens,
    set: setOpening,
    stays: setupStays || !opensRows(view.layout),
  });
  const openRow = useOpenRow(view.id, opens);
  const panels = usePropertyPanel({
    databaseId: page.id,
    database,
    view,
    change,
    row: rows[0]?.id,
    // A list has no place for it before a row has a value.
    onMade: ({ name }) => toast(t("databases.view.everyRowHas", { property: name })),
  });
  const broken = useBroken(page.id, database);
  const [totalsAt, setTotalsAt] = useState<HTMLElement | null>(null);
  /** Whether a chart shows its numbers in place of the drawing: for whoever looks now alone. */
  const [asTable, setAsTable] = useState(false);
  const [coloursAt, setColoursAt] = useState<HTMLElement | null>(null);
  const [quickAt, setQuickAt] = useState<HTMLElement | null>(null);
  const [sprintsAt, setSprintsAt] = useState<HTMLElement | null>(null);
  /** The values of a Choice are a board's columns, so one without any goes on to them. */
  const setUpColumns = (property: Property) => {
    if (property.type === "choice") panels.open(property, more.current!);
  };
  const templates = templatesOf(pages ?? [], { databaseId: page.id });
  const every = everyTemplateOf(templates, page.id, setup);
  const heldBy = (template: Page | null) => (template ? valuesOf(template.id) : {});
  /** What a new row holds besides what its Template does. */
  const newValues = (template: Page | null) => ({
    ...(tile && valuesOverTemplate(setup, tile.view, today, heldBy(template), tile.page)),
    ...valuesOverTemplate(setup, view, today, heldBy(template), thisPage),
  });
  /** Has a Custom block add one, from the Template every new row starts from. */
  const addRow = (title: string, values: GivenValues) =>
    void makeRow(queryClient, page, title, {
      template: every ?? null,
      values: { ...newValues(every ?? null), ...values },
    });
  /** What a new row holds so that it stands in this column or group. */
  const heldIn = (id: string): GivenValues => {
    if (by) return { [by.id]: valueInColumn(id) };
    if (!groupedBy) return {};
    const value = valueOfNew(groupedBy, groupNamed(groupedBy, id, {}), today);
    return value === undefined ? {} : { [groupedBy.by.id]: value };
  };
  /** The person is at this new row, which stays where it was made: on top, or right after another. */
  const cameToNew = (made: Page, column: string | undefined, after?: string) => {
    if (groupedBy && column !== undefined) {
      groups?.hold(made.id, heldIn(column)[groupedBy.by.id] ?? null);
    }
    stayNew(made.id, after);
  };
  const isOpening = useRef(false);
  /** Makes a row and opens it, to be written there. It goes again if nothing is (new-rows.ts). */
  const open = async (at: HTMLElement, { column, day, template = every ?? null }: Opened = {}) => {
    // A second press on New means the same row.
    if (isOpening.current) return;
    isOpening.current = true;
    const values = newValues(template);
    if (on && day) values[on.id] = day;
    const here = router.state.location.pathname;
    const made = await makeRow(queryClient, page, "", {
      template,
      values: { ...values, ...(column === undefined ? {} : heldIn(column)) },
      opensFrom: at,
    });
    isOpening.current = false;
    if (!made) return;
    // Whoever went on to something else meanwhile is at that.
    if (router.state.location.pathname !== here)
      return void discardUnwritten(queryClient, router, made.id);
    cameToNew(made, column);
    openRow(made);
  };
  const { naming, start } = useNaming(
    async (title, pressed, { column, parent, after, under }) => {
      const template = every ?? null;
      const made = await makeRow(queryClient, page, title, {
        template,
        values: {
          ...newValues(template),
          ...(column === undefined ? {} : heldIn(column)),
          ...(nesting && parent !== undefined ? { [nesting.by.id]: [parent] } : {}),
        },
        under: under ?? after,
      });
      if (made) {
        // However many are typed one after the other, all of them show.
        const { most: asked, show } = useShownRows.getState();
        const of = column === undefined ? view.id : cardsOf(view.id, column);
        show(of, (asked[of] ?? (column === undefined ? atOnce : inGroupAtOnce)) + 1);
      }
      // Whoever left it for something else is at that.
      if (made && pressed) cameToNew(made, column, after);
      return made;
    },
    // Only in a table a value is changed where it stands.
    isTable ? properties[0] : undefined,
    titleNameOf(setup),
  );
  const columns = useBoardColumns({
    view,
    by,
    rows: listed,
    valuesOf,
    staying,
  });
  const groups = useRowGroups({
    view,
    setup,
    from: groupedBy,
    rows: listed,
    fitting,
    valuesOf,
    today,
    atOnce: inGroupAtOnce,
    staying,
    typed: typedRows,
    nest: nesting?.nest ?? null,
  });
  const sub = useSubItems({
    nesting,
    lines: groups ? groups.all.map((group) => group.lines) : [lines ?? []],
    isSorted,
    keep,
  });
  const order = useRowOrder({ rows, next, isSorted, keep, across: isGallery, sub });
  useRowsInOrder({
    view,
    listed,
    drawn: standing,
    nest: nesting?.nestToGoThrough ?? null,
    groups,
    columns: by ? columns : null,
    on,
    valuesOf,
    narrow,
    most,
  });
  const totals = useTotals({ view, database, fitting, unsure, today });
  const moves = useCardMoves({
    by: by ?? groupedBy?.by ?? null,
    columns: groups?.all ?? columns.all,
    into: groups?.into ?? columns.into,
    valuesOf,
    isSorted,
    keep: (id, place) => {
      const value = groupedBy && place.holds?.values[groupedBy.by.id];
      if (value !== undefined) groups?.hold(id, value);
      return keep(id, place);
    },
    sub: groups ? sub : null,
  });
  /** A column or a group folds open for a new row in it; where one column shows, none is folded. */
  const unfold = (column: string) => {
    if ((narrow && isBoard) || !view.folded.some((id) => id === column)) return;
    change({ folded: view.folded.filter((id) => id !== column) });
  };
  const openIn = (column: string, at: HTMLElement, template?: Page | null) => {
    unfold(column);
    void open(at, { column, template });
  };

  const colourOf = useMemo(() => {
    const colourWith = colourIn({ setup, view, waits, today, page: thisPage });
    const titles = new Map(all.map(({ id, title }) => [id, title]));
    return (rowId: string) => colourWith(withTitle(valuesOf(rowId), titles.get(rowId) ?? ""));
  }, [all, setup, view, waits, today, thisPage, valuesOf]);

  const asksIn = (one: View) => conditionsOf(setup, one).length > 0;
  const filtered = all.length > 0 && (asksIn(view) || (tile !== undefined && asksIn(tile.view)));
  const working =
    slow && t(filtered ? "databases.view.workingFilter" : "databases.view.workingView");
  const noRows = unsure
    ? working
    : isNarrowed && inFilter.length > 0
      ? t("databases.view.noneFound")
      : t(filtered ? "databases.view.noneFit" : "databases.view.noRows");

  const shown: ShownRows = {
    label: view.name,
    rows,
    properties,
    valuesOf,
    waits,
    colourOf,
    unsure,
    today,
    order,
  };
  const selects = { database, databaseId: page.id, viewId: view.id, rows: listed };
  const mayStart = mayAdd && !keepsDailyNotes ? openIn : null;
  /** After the rows, or those of a group, new ones are typed one after the other. */
  const addRows = (at: HTMLElement, group?: RowGroup) => {
    const seen = group?.shown ?? rows;
    const nested = group ? group.lines : (lines ?? []);
    // Under the last one that is no sub-item, and has none that are still hidden.
    const isCut = (nested[seen.length]?.depth ?? 0) > 0;
    const tops = nested.slice(0, seen.length).filter(({ depth }) => depth === 0);
    const last = nesting ? tops.at(isCut ? -2 : -1)?.row : seen.at(-1);
    start(at, { atEnd: true, after: last?.id, column: group?.id });
  };
  const mayAddRows = mayStart && !unsure && !isNarrowed && !hidesControls && !onPaper;
  // Without rows there is nothing to add up.
  const shownTotals = fitting.length > 0 || unsure ? totals : { ...totals, all: [] };
  /** For a row's "…" where the View shows sub-items. A new one stands in the same group. */
  const subItemsOf = (row: Page, group?: RowGroup): TreeMenuItem[] => {
    if (!sub) return [];
    const mayHave = mayStart && (!group || (groups && canStartIn(groups, group)));
    const startUnder = (parent: string) => {
      const at = inView(`[data-row="${parent}"] [data-row-more]`)!;
      if (group) unfold(group.id);
      start(at, { parent, column: group?.id });
    };
    return sub.itemsOf(row, mayHave ? startUnder : null, !group);
  };
  const inGroups = {
    view,
    change,
    groups,
    moves,
    startIn: mayStart,
    addRows: mayAddRows ? addRows : null,
    naming,
    totals: shownTotals,
    sub,
    subItemsOf,
  };
  const layouts: MenuOfChoices = {
    label: t("databases.view.layout"),
    choices: viewLayouts.map((layout) => ({
      label: layoutName(layout),
      icon: <LayoutSign layout={layout} />,
      picked: layout === view.layout,
      run: () => {
        if (layout === view.layout) return;
        change(layoutSet(setup, layout, view));
      },
    })),
  };
  const groupBy: TreeMenuLine[] = [
    {
      label: t(isChart ? "databases.view.goesBy" : "databases.view.groupBy"),
      choices: [
        ...(isChart
          ? []
          : [
              {
                label: t("databases.view.noGroups"),
                picked: !grouped.by,
                run: () => change({ groups: null }),
              },
            ]),
        ...groupProperties(setup).map((property) => ({
          label: property.name,
          picked: property.id === grouped.by?.id,
          run: () =>
            property.id !== grouped.by?.id && change({ groups: newGroups(property), folded: [] }),
        })),
      ],
    },
    ...(grouped.by && grouped.step
      ? [
          {
            label: t("databases.view.groupForEach"),
            choices: groupSteps.map((step) => ({
              label: stepName(step),
              picked: step === grouped.step,
              run: () => change({ groups: { property: grouped.by.id, step }, folded: [] }),
            })),
          },
        ]
      : []),
  ];
  const parents = parentProperties(setup, page.id);
  const parentName = t("databases.view.parent");
  const addParent = async () => {
    const made = await addProperty(queryClient, page.id, {
      name: freeName(parentName, setup),
      type: "pages",
      linksTo: page.id,
      single: true,
      // Where a row stands says it already.
      view: undefined,
    });
    if (made) change({ under: made.property.id });
  };
  const subItems: MenuOfChoices = {
    label: t("databases.view.subItems"),
    choices: [
      {
        label: t("databases.view.noSubItems"),
        picked: !nesting,
        run: () => change({ under: null }),
      },
      ...parents.map((property) => ({
        label: property.name,
        picked: property.id === nesting?.by.id,
        run: () => change({ under: property.id }),
      })),
      ...(parents.length === 0
        ? [
            {
              label: t("databases.view.byNewProperty", { name: freeName(parentName, setup) }),
              run: () => void addParent(),
            },
          ]
        : []),
    ],
  };
  const rowsOpen: MenuOfChoices = {
    label: t("databases.opening.rows"),
    choices: rowOpenings.map((each) => ({
      label: t(`databases.opening.${each}`),
      icon: <OpeningSign opens={each} />,
      picked: each === opens,
      run: () => setOpening(each),
    })),
  };
  const { chart } = view;
  const drawnAs: TreeMenuLine[] = [
    {
      label: t("databases.view.drawAs"),
      choices: chartKinds.map((kind) => ({
        label: chartName(kind),
        picked: kind === chart.kind,
        run: () => kind !== chart.kind && change({ chart: { ...chart, kind } }),
      })),
    },
    ...(chart.kind === "parts"
      ? []
      : [
          {
            label: t("databases.view.addedUp"),
            picked: chart.running,
            run: () => change({ chart: { ...chart, running: !chart.running } }),
          },
        ]),
  ];
  const { gallery } = view;
  const cards: TreeMenuLine[] = [
    {
      label: t("databases.view.cardSize"),
      choices: cardSizes.map((size) => ({
        label: t(`databases.view.cardSizes.${size}`),
        picked: size === gallery.size,
        run: () => size !== gallery.size && change({ gallery: { ...gallery, size } }),
      })),
    },
    {
      label: t("databases.view.preview"),
      picked: gallery.preview,
      run: () => change({ gallery: { ...gallery, preview: !gallery.preview } }),
    },
  ];
  const blocks = isCustom ? blocksFor(pages ?? [], page) : [];
  const drawnBy: MenuOfChoices[] = [
    {
      label: t("blocks.drawnBy"),
      choices: blocks.map((block) => ({
        label: pageTitle(block),
        picked: block.id === view.block,
        run: () => block.id !== view.block && change({ block: block.id }),
      })),
    },
  ];
  const others = columnProperties(setup);
  const comeFrom: MenuOfChoices = {
    label: t("databases.view.columnsFrom"),
    choices: others.map(({ id, name }) => ({
      label: name,
      picked: id === by?.id,
      run: () => change({ by: id }),
    })),
  };
  const daysComeFrom: MenuOfChoices = {
    label: t(isTimeline ? "databases.view.startsOn" : "databases.view.daysFrom"),
    choices: dayProperties(setup).map(({ id, name }) => ({
      label: name,
      picked: id === on?.id,
      run: () => change({ on: id }),
    })),
  };
  const { timeline } = view;
  const time: TreeMenuLine[] = [
    {
      label: t("databases.view.endsOn"),
      choices: [
        {
          label: t("databases.view.noEnd"),
          picked: !until,
          run: () => change({ timeline: { ...timeline, until: null } }),
        },
        ...dayProperties(setup)
          .filter(({ id }) => id !== on?.id)
          .map(({ id, name }) => ({
            label: name,
            picked: id === until?.id,
            run: () => change({ timeline: { ...timeline, until: id } }),
          })),
      ],
    },
    {
      label: t("databases.view.timeShown"),
      choices: timelineSteps.map((step) => ({
        label: stepName(step),
        picked: step === timeline.step,
        run: () => step !== timeline.step && change({ timeline: { ...timeline, step } }),
      })),
    },
  ];
  const waiting = waitsOf(setup, page.id);
  const dependencies = waiting && {
    by: waiting.by,
    isDone: (id: string) => isDone(setup, valuesOf(id)),
  };
  const waitWhere = {
    databaseId: page.id,
    setup,
    dates:
      on && isDaySettable(on) && (!until || isDaySettable(until))
        ? { from: on.id, until: until?.id ?? null }
        : null,
  };
  const weekOrMonth: MenuOfChoices = {
    label: t("databases.view.timeShown"),
    choices: calendarSteps.map((step) => ({
      label: stepName(step),
      picked: step === view.calendar.step,
      run: () => step !== view.calendar.step && change({ calendar: { step } }),
    })),
  };
  /** Opens one where the View has its place for it; `template` as `NewRowButton` gives it. */
  const startNew = (at: HTMLElement, template?: Page | null) => {
    // A day has at most one note.
    if (keepsDailyNotes && template === undefined) return void openToday(router);
    const used = template === undefined ? (every ?? null) : template;
    const values = { ...heldBy(used), ...newValues(used) };
    if (groupedBy) {
      return openIn(groupOf(groupedBy, values[groupedBy.by.id]), at, template);
    }
    if (on) {
      if (!isDaySettable(on)) return void open(at, { template });
      const held = values[on.id];
      const given = typeof held === "string" ? held : null;
      const shows = { at: dayAt(view.id, today), today };
      const day = isTimeline
        ? dayOfNewIn(given, { ...shows, step: timeline.step })
        : dayOfNew(given, { ...shows, narrow, step: view.calendar.step });
      useShownRows.getState().goTo(view.id, firstDay(day)!);
      return void open(at, { day, template });
    }
    if (!by) return void open(at, { template });
    const column = narrow ? columns.picked?.id : undefined;
    openIn(column ?? columnOfNew(by, values), at, template);
  };
  const drawnAsTable: TreeMenuItem[] = isChart
    ? [
        {
          label: t(asTable ? "databases.view.asDrawing" : "databases.view.asTable"),
          run: () => setAsTable(!asTable),
        },
      ]
    : [];
  const wayOut: TreeMenuItem[] =
    (narrow || tight || hidesControls) && inPage ? [{ ...inPage.open.item, separated: true }] : [];
  /** A board without columns has no place for a card, nor a calendar without days. */
  const takesNew = mayAdd && isLaidOut;
  /** What stands over the rows otherwise. */
  const fromTheBar: TreeMenuLine[] = hidesControls
    ? [
        ...(takesNew
          ? [{ label: t("databases.view.newRow"), run: () => startNew(more.current!) }]
          : []),
        ...(tabs?.menu ? [tabs.menu] : []),
      ]
    : [];
  /** What is there to do where it stays as it is set up. */
  const withoutSetup = [
    ...fromTheBar,
    ...(finds ? findRows.items : []),
    ...drawnAsTable,
    ...wayOut,
  ];
  const everything = [
    ...fromTheBar,
    ...(finds ? findRows.items : []),
    { label: t("things.properties"), run: () => panels.openList(more.current!) },
    layouts,
    ...(isBoard && others.length > 0 ? [comeFrom] : []),
    ...(hasDays(view.layout) && daysComeFrom.choices.length > 0 ? [daysComeFrom] : []),
    ...(on && isCalendar ? [weekOrMonth] : []),
    ...(on && isTimeline ? [...time, ...dependencyItems(queryClient, waitWhere)] : []),
    ...(isGallery ? cards : []),
    ...(blocks.length > 0 ? drawnBy : []),
    ...(drawingBlock
      ? [
          {
            label: t("pages.openNamed", { title: pageTitle(drawingBlock) }),
            run: () => void router.navigate(pageLink(drawingBlock)),
          },
        ]
      : []),
    ...(isChart ? drawnAs : []),
    ...(hasGroups(view.layout) && groupProperties(setup).length > 0 ? groupBy : []),
    ...(inLines ? [subItems] : []),
    ...(opensRows(view.layout) ? [rowsOpen] : []),
    ...(hasTotals(view.layout)
      ? [{ label: t("databases.lines.totals"), run: () => setTotalsAt(more.current) }]
      : []),
    ...drawnAsTable,
    // Its rules are for rows, and neither of these has any of its own.
    ...(isChart || isDashboard
      ? []
      : [{ label: t("databases.view.colors"), run: () => setColoursAt(more.current) }]),
    ...dueDateChoices(queryClient, { databaseId: page.id, setup }),
    ...sprintItems(queryClient, {
      page,
      database,
      pages: pages ?? [],
      add: () => setSprintsAt(more.current),
    }),
    // A quick note for a day goes into that day's note.
    ...(keepsDailyNotes
      ? []
      : [{ label: t("actions.titles.quickNoteOpen"), run: () => setQuickAt(more.current) }]),
    // They are about its pill.
    ...(hidesControls ? [] : (tabs?.items ?? [])),
    ...wayOut,
    ...(inPage?.items ?? []),
  ];
  const tools = (
    <div className="ml-auto flex shrink-0 items-center gap-0.5">
      {finds && !hidesControls && findRows.inBar}
      {/* The panel of a View that goes meanwhile isn't the next one's. */}
      {!setupStays && !hidesControls && (
        <FilterButton
          key={`filter ${view.id}`}
          setup={setup}
          view={view}
          change={change}
          inPage={inPage !== undefined}
          narrow={narrow}
        />
      )}
      {/* What a figure adds up has no order, a chart has that of its groups, and each tile its own. */}
      {!setupStays && !hidesControls && !isFigures && !isChart && !isDashboard && (
        <SortButton
          key={`sort ${view.id}`}
          databaseId={page.id}
          setup={setup}
          view={view}
          change={change}
          narrow={narrow}
        />
      )}
      {!narrow && !tight && !hidesControls && inPage?.open.button}
      {(!setupStays || withoutSetup.length > 0) && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              ref={more}
              variant="ghost"
              size="icon-sm"
              data-block-more=""
              aria-label={t("databases.view.more", { view: view.name })}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <TreeDropdownItems items={setupStays ? withoutSetup : everything} />
        </DropdownMenu>
      )}
      {takesNew && !hidesControls && (
        <NewRowButton database={page} templates={templates} every={every} start={startNew} />
      )}
    </div>
  );
  const tileTools = tile && (
    <div className="ml-auto flex items-center gap-0.5">
      {takesNew && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("databases.view.tiles.newRow", { view: view.name })}
          title={t("databases.view.newRow")}
          onClick={({ currentTarget }) => startNew(currentTarget)}
        >
          <Plus />
        </Button>
      )}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={more}
            variant="ghost"
            size="icon-sm"
            aria-label={t("databases.view.more", { view: view.name })}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <TreeDropdownItems items={tile.items} />
      </DropdownMenu>
    </div>
  );
  const nameOnPaper = tile?.name ?? (hidesControls ? null : tabs?.shownName);
  return (
    <RoomContext value={room}>
      <RowsOpen value={opens}>
        <div
          ref={ref}
          {...viewMark(view.id)}
          {...tellsWhereOneIs}
          className="group/view relative flex flex-col"
        >
          {onPaper ? (
            nameOnPaper && <div className="pb-1 font-medium text-strong">{nameOnPaper}</div>
          ) : (
            <div
              ref={tell}
              className={cn(
                hidesControls ? alone : "flex flex-wrap items-center gap-x-0.5 gap-y-1.5 pb-2.5",
                cut && !hidesControls && inSight,
              )}
            >
              {!hidesControls && tabs?.pills}
              {tile?.name}
              {onlyToRead
                ? !tile && <div className="ml-auto">{inPage?.open.button}</div>
                : (tileTools ?? tools)}
              {!hidesControls && findRows.under}
              {!hidesControls && inPage?.said && <div className="basis-full">{inPage.said}</div>}
            </div>
          )}
          {hidesControls && findRows.under && <div className="flex pb-2.5">{findRows.under}</div>}
          {/* The grip of the block stands beside the first line, which is one of the rows' own now.
              Where ticks and dots are beside that already, it stands at the block's upper edge. */}
          {hidesControls && !onPaper && (
            <span
              aria-hidden
              data-first-line=""
              className={cn(
                "pointer-events-none absolute inset-x-0 touch:hidden",
                inLines ? "-top-4 h-5" : "top-0 h-control-sm",
              )}
            />
          )}
          {panels.panel}
          <TotalsPanel
            setup={setup}
            view={view}
            change={change}
            at={totalsAt}
            close={() => setTotalsAt(null)}
          />
          <ColoursPanel
            setup={setup}
            view={view}
            change={change}
            inPage={inPage !== undefined}
            at={coloursAt}
            close={() => setColoursAt(null)}
          />
          <QuickEntryPanel
            databaseId={page.id}
            setup={setup}
            at={quickAt}
            close={() => setQuickAt(null)}
          />
          <AddSprintsPanel
            page={page}
            today={today}
            at={sprintsAt}
            close={() => setSprintsAt(null)}
          />
          <div {...valuesTogether} role="tabpanel" aria-label={view.name} className="flex flex-col">
            {isLaidOut && !(isTable && !narrow) && (
              <BrokenLines
                properties={properties}
                broken={broken}
                open={(property, at) => panels.open(property, at)}
              />
            )}
            {isDashboard ? (
              <ViewDashboard
                {...{ page, setup, view, change, narrow }}
                inPage={inPage !== undefined}
                draw={({ view: other, change: changeOther, ...own }) => (
                  <ViewFrame
                    {...{ page, database, today, mayAdd }}
                    view={other}
                    change={changeOther}
                    tile={{ ...own, view, rows: fitting, unsure, page: thisPage }}
                  />
                )}
              />
            ) : isFigures ? (
              <ViewFigures
                key={view.id}
                label={view.name}
                view={view}
                database={database}
                figures={totals.all}
                isTile={tile !== undefined}
                rows={fitting}
                today={today}
                change={change}
              />
            ) : isChart && !grouped.by ? (
              <NothingToGoBy
                {...{ layout: "chart", setup, view, change, narrow }}
                databaseId={page.id}
                lost={grouped.lost}
              />
            ) : isChart ? (
              <ViewChart
                key={view.id}
                label={view.name}
                view={view}
                database={database}
                rows={fitting}
                today={today}
                narrow={narrow}
                asTable={asTable}
                isTile={tile !== undefined}
                change={change}
              />
            ) : isBoard && !from.by ? (
              <NothingToGoBy
                {...{ layout: "board", setup, view, change, narrow }}
                databaseId={page.id}
                lost={from.lost}
                onAdded={setUpColumns}
              />
            ) : (isCalendar || isTimeline) && !on ? (
              <NothingToGoBy
                {...{ layout: isTimeline ? "timeline" : "calendar", setup, view, change, narrow }}
                databaseId={page.id}
                lost={"lost" in fromDays ? fromDays.lost : null}
              />
            ) : on && isTimeline ? (
              <ViewTimeline
                key={view.id}
                {...shown}
                {...{ on, until, keep, staying, narrow }}
                viewId={view.id}
                step={timeline.step}
                dependencies={dependencies}
                rows={daysWait ? [] : listed}
                unsure={unsure || daysWait}
                startOn={null}
              />
            ) : on ? (
              <ViewCalendar
                key={view.id}
                {...shown}
                {...{ on, keep, staying, narrow, isSorted }}
                step={view.calendar.step}
                viewId={view.id}
                // Which day a row is on isn't known while the Formula that gives it waits.
                rows={daysWait ? [] : listed}
                unsure={unsure || daysWait}
                startOn={
                  mayAdd && !keepsDailyNotes && isDaySettable(on)
                    ? (day, at) => void open(at, { day })
                    : null
                }
              />
            ) : by && narrow ? (
              <OneColumn
                {...shown}
                columns={columns}
                moves={moves}
                by={by}
                view={view}
                change={change}
                setUp={(at) => panels.open(by, at)}
              />
            ) : by ? (
              <ViewBoard
                key={view.id}
                {...shown}
                columns={columns}
                moves={moves}
                by={by}
                view={view}
                change={change}
                startIn={mayStart}
              />
            ) : isGallery ? (
              <ViewGalleryCards {...shown} gallery={gallery} narrow={narrow} />
            ) : isFeed ? (
              <ViewFeed {...shown} />
            ) : isCustom ? (
              <ViewCustom
                {...shown}
                view={view}
                change={change}
                page={page}
                database={database}
                addRow={mayStart && addRow}
                block={drawingBlock}
                blocks={blocks}
                // All of them: what a block leaves out is its own to say.
                rows={fitting}
              />
            ) : isList ? (
              <SelectsRows key={view.id} {...selects}>
                <RenamesRows>
                  <ViewList {...shown} {...inGroups} narrow={narrow} />
                </RenamesRows>
              </SelectsRows>
            ) : (
              <SelectsRows key={view.id} {...selects}>
                <RenamesRows>
                  <ViewTable
                    {...shown}
                    {...inGroups}
                    databaseId={page.id}
                    database={database}
                    goesOn={standing.slice(most).map(({ id }) => id)}
                    hidesControls={hidesControls}
                    newRow={mayStart && !unsure ? () => newValues(every ?? null) : null}
                  />
                </RenamesRows>
              </SelectsRows>
            )}
            {by && !setupStays && optionsOf(by).length === 0 && (
              <Button variant="outline" className="self-start" onClick={() => setUpColumns(by)}>
                {t("databases.view.addValues", { property: by.name })}
              </Button>
            )}
            {daysWait && slowDays && (
              <p className="px-2 py-3 text-row text-muted-foreground">
                {t("databases.view.workingDays")}
              </p>
            )}
            {listed.length === 0 &&
              noRows &&
              (isLaidOut || (isFigures && filtered) || (isChart && grouped.by)) && (
                <p
                  className={cn(
                    "py-3 text-row text-muted-foreground",
                    !narrow && (isTable || isCalendar || isTimeline) && "px-2",
                  )}
                >
                  {noRows}
                </p>
              )}
            {/* A table has "+" after its last column; a list has no columns. */}
            {isList && !setupStays && !tile && propertiesOf(setup).length === 0 && (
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
            {(isGallery || isFeed || (inLines && !groups)) && (
              <ShowMoreRows
                of={view.id}
                hidden={standing.slice(most).map(({ id }) => id)}
                atOnce={atOnce}
                inLine={isList || isFeed}
              />
            )}
            {isList && <TotalLines totals={shownTotals.all} />}
          </div>
        </div>
      </RowsOpen>
    </RoomContext>
  );
}

/** What a new row is opened with. */
interface Opened {
  /** On a board the column, else the group, it is made in. */
  column?: string | undefined;
  /** On a calendar and a timeline: the day it is made on. */
  day?: Day | undefined;
  /** The Template it starts from, or null for none; else what every row starts from. */
  template?: Page | null | undefined;
}

/** What new rows are typed with. */
interface Start {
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
    /** The person ended it, so the last one has the focus once it is there. */
    isOver?: boolean;
  };
}

/**
 * The new row that gets its title: nothing is made before that is typed, so Esc
 * leaves nothing behind. `first` is the Property that Tab goes on to, `label` what titles
 * are called there. Enter starts another one under it.
 */
function useNaming(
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
    if (made.by === "enter") titleOf(made.id)?.focus();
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
