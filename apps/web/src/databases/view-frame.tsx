// A View of a Database: those of its rows that fit it, in its order, laid out as it says
// where there is room, and as a list where there isn't, or what they come to as figures or
// a chart. Over them are Filter,
// Sort, "…" and New. It takes the View and the way to change it, and never asks where
// that is kept, so that one in a Page's text can plug in too. What only one layout knows is in
// that layout's own module (layouts.ts).

import {
  rowOpenings,
  viewLayouts,
  type Day,
  type Page,
  type RowOpening,
  type View,
} from "@loom/contract";
import {
  colourIn,
  conditionsOf,
  hasTotals,
  holdsValues,
  isInLines,
  layoutName,
  layoutSet,
  openingOf,
  openingSet,
  opensRows,
  shownIn,
  withTitle,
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
import { use, useMemo, useRef, useState, type ReactNode } from "react";
import { useDailyNotes } from "../daily-notes/daily-notes-query.ts";
import { usePages } from "../pages/pages-query.ts";
import {
  TreeDropdownItems,
  type MenuOfChoices,
  type TreeMenuItem,
  type TreeMenuLine,
} from "../shell/tree-menu.tsx";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { AddSprintsPanel } from "./add-sprints-panel.tsx";
import { tellsWhereOneIs, viewMark } from "./at-view.ts";
import { BrokenLines, useBroken } from "./broken-formula.tsx";
import { ColoursPanel } from "./colours-panel.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { dueDateChoices } from "./due-date.ts";
import { useFindRows } from "./find-rows.tsx";
import type { AboutView, ToDraw } from "./layout.ts";
import { LayoutSign } from "./layout-signs.tsx";
import { layouts } from "./layouts.ts";
import { NewRowButton } from "./new-row-button.tsx";
import { OnlyToRead, useSetupStays } from "./only-to-read.ts";
import { OpeningSign } from "./opening-sign.tsx";
import { usePropertyPanel } from "./property-panel.tsx";
import { QuickEntryPanel } from "./quick-entry-panel.tsx";
import { useOpenRow } from "./row-link.tsx";
import { RowsOpen, useTellOpening } from "./rows-beside.ts";
import { OnPaper } from "./shown-rows.ts";
import { sprintItems } from "./sprints.ts";
import { useAddingRows } from "./use-adding-rows.ts";
import { inSight, RoomContext, useRoom } from "./use-room.ts";
import { useViewRows } from "./use-view-rows.ts";
import { valuesTogether } from "./values/from-value-to-value.ts";
import type { ViewHandle } from "./view-changes.ts";
import type { OnDashboard } from "./view-dashboard.tsx";
import { FilterButton, SortButton, TotalsPanel } from "./view-panels.tsx";
import type { ViewTabs } from "./view-pills.tsx";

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
  const queryClient = useQueryClient();
  const router = useRouter();
  const keepsDailyNotes = useDailyNotes()?.databaseId === page.id;
  const { ref, narrow, cut, tight, tell } = useRoom(tile !== undefined);
  const room = useMemo(() => ({ cut, tight, tell }), [cut, tight, tell]);
  // One that is only read says how it is set up, so it keeps that line.
  const hidesControls = inPage?.hidesControls === true && !onlyToRead;
  const known = usePages();
  const pages = useMemo(() => known ?? [], [known]);
  const { setup, valuesOf, waits } = database;
  const layout = layouts[view.layout];
  const stands = useMemo(() => layout.stands({ setup, view, pages }), [layout, setup, view, pages]);
  const more = useRef<HTMLButtonElement>(null);
  const hasRows = opensRows(view.layout);
  // A dashboard's tiles have no room to look.
  const finds = hasRows && !tile && !onlyToRead;
  const rows = useViewRows({
    view,
    database,
    page,
    pages,
    today,
    layout,
    stands,
    narrow,
    finds,
    thisPage,
    tile,
  });
  const { all, unsure } = rows;
  const findRows = useFindRows({
    viewId: view.id,
    typed: rows.typed,
    found: rows.fitting.length,
    narrow: narrow || tight || hidesControls,
    more,
  });
  const slow = useAfter(unsure, spinnerAfterMs);
  const saidByPlace = [stands.columns?.id, stands.on?.id, stands.until?.id];
  // The column a card stands in says that value, and so does the day a row stands on; nothing
  // is pressed where it is only read.
  const properties = shownIn(setup, view).filter(
    (property) => !saidByPlace.includes(property.id) && (!onlyToRead || holdsValues(property)),
  );
  const opens = openingOf(view);
  const setOpening = (to: RowOpening) => {
    if (to !== opens) change(openingSet(view, to));
  };
  useTellOpening(view.id, {
    view: view.name,
    opens,
    set: setOpening,
    stays: setupStays || !hasRows,
  });
  const openRow = useOpenRow(view.id, opens);
  const adding = useAddingRows({
    page,
    pages,
    database,
    view,
    change,
    today,
    layout,
    stands,
    rows,
    narrow,
    mayAdd,
    firstValue: layout.hasCells ? properties[0] : undefined,
    thisPage,
    tile,
    openRow,
  });
  const panels = usePropertyPanel({
    databaseId: page.id,
    database,
    view,
    change,
    row: rows.shown[0]?.id,
    // A list has no place for it before a row has a value.
    onMade: ({ name }) => toast(t("databases.view.everyRowHas", { property: name })),
  });
  const broken = useBroken(page.id, database);
  const [asTable, showAsTable] = useState(false);
  const [totalsAt, setTotalsAt] = useState<HTMLElement | null>(null);
  const [coloursAt, setColoursAt] = useState<HTMLElement | null>(null);
  const [quickAt, setQuickAt] = useState<HTMLElement | null>(null);
  const [sprintsAt, setSprintsAt] = useState<HTMLElement | null>(null);

  const colourOf = useMemo(() => {
    const colourWith = colourIn({ setup, view, waits, today, page: thisPage });
    const titles = new Map(all.map(({ id, title }) => [id, title]));
    return (rowId: string) => colourWith(withTitle(valuesOf(rowId), titles.get(rowId) ?? ""));
  }, [all, setup, view, waits, today, thisPage, valuesOf]);

  const asksIn = (one: View) => conditionsOf(setup, one).length > 0;
  const isFiltered = all.length > 0 && (asksIn(view) || (tile !== undefined && asksIn(tile.view)));
  const whyNone = () => {
    if (rows.listed.length > 0 || (unsure && !slow)) return null;
    if (unsure) return t(`databases.view.${isFiltered ? "workingFilter" : "workingView"}`);
    if (rows.noneFound) return t("databases.view.noneFound");
    return t(`databases.view.${isFiltered ? "noneFit" : "noRows"}`);
  };

  const about: AboutView = {
    page,
    database,
    view,
    change,
    pages,
    stands,
    today,
    narrow,
    asTable,
    showAsTable,
    queryClient,
    router,
  };
  const toDraw: ToDraw = {
    ...about,
    rows,
    shown: {
      label: view.name,
      rows: rows.shown,
      properties,
      valuesOf,
      waits,
      colourOf,
      unsure,
      today,
      order: rows.order,
    },
    adding,
    inPage: inPage !== undefined,
    isTile: tile !== undefined,
    hidesControls,
    isFiltered,
    none: whyNone(),
    broken: (
      <BrokenLines
        properties={properties}
        broken={broken}
        open={(property, at) => panels.open(property, at)}
      />
    ),
    panels,
    more,
    drawTile: ({ view: other, change: changeOther, ...own }) => (
      <ViewFrame
        {...{ page, database, today, mayAdd }}
        view={other}
        change={changeOther}
        tile={{ ...own, view, rows: rows.fitting, unsure, page: thisPage }}
      />
    ),
  };

  const layoutChoices: MenuOfChoices = {
    label: t("databases.view.layout"),
    choices: viewLayouts.map((each) => ({
      label: layoutName(each),
      icon: <LayoutSign layout={each} />,
      picked: each === view.layout,
      run: () => each !== view.layout && change(layoutSet(setup, each, view)),
    })),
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
  const looks = layout.looks?.(about) ?? [];
  const wayOut: TreeMenuItem[] =
    (narrow || tight || hidesControls) && inPage ? [{ ...inPage.open.item, separated: true }] : [];
  /** A board without columns has no place for a card, nor a calendar without days. */
  const takesNew = mayAdd && stands.isLaidOut;
  /** What stands over the rows otherwise. */
  const fromTheBar: TreeMenuLine[] = hidesControls
    ? [
        ...(takesNew
          ? [{ label: t("databases.view.newRow"), run: () => adding.startNew(more.current!) }]
          : []),
        ...(tabs?.menu ? [tabs.menu] : []),
      ]
    : [];
  /** What is there to do where it stays as it is set up. */
  const withoutSetup = [...fromTheBar, ...(finds ? findRows.items : []), ...looks, ...wayOut];
  const everything = [
    ...fromTheBar,
    ...(finds ? findRows.items : []),
    { label: t("things.properties"), run: () => panels.openList(more.current!) },
    layoutChoices,
    ...(layout.settings?.(about) ?? []),
    ...(hasRows ? [rowsOpen] : []),
    ...(hasTotals(view.layout)
      ? [{ label: t("databases.lines.totals"), run: () => setTotalsAt(more.current) }]
      : []),
    ...looks,
    ...(layout.hasNoColours
      ? []
      : [{ label: t("databases.view.colors"), run: () => setColoursAt(more.current) }]),
    ...dueDateChoices(queryClient, { databaseId: page.id, setup }),
    ...sprintItems(queryClient, {
      page,
      database,
      pages,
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
    <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-0.5">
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
      {!setupStays && !hidesControls && hasRows && (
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
        <NewRowButton
          database={page}
          templates={adding.templates}
          every={adding.every}
          start={adding.startNew}
        />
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
          onClick={({ currentTarget }) => adding.startNew(currentTarget)}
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
                isInLines(view.layout) ? "-top-4 h-5" : "top-0 h-control-sm",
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
            <layout.Draw {...toDraw} />
          </div>
        </div>
      </RowsOpen>
    </RoomContext>
  );
}
