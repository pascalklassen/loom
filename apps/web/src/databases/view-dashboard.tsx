// A View as a dashboard: other Views of its Database side by side, each a tile that is drawn
// as that View is on its own. What is changed in a tile is changed in that View; the
// dashboard has only which ones it shows, in which order and how wide.

import { viewLayouts, type Page, type View, type ViewLayout, type ViewPatch } from "@loom/contract";
import { layoutName, tilesOf, viewsForTiles, type ThisPage } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { pagePlaceLink } from "../shell/links.ts";
import { TreeDropdownItems, type TreeMenuItem } from "../shell/tree-menu.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { standsByNothing, type Layout, type ToDraw } from "./layout.ts";
import { LayoutSign } from "./layout-signs.tsx";
import { useSetupStays } from "./only-to-read.ts";
import { withoutRows } from "./rows-in-order.ts";
import { DropLine, inFrontOf, stepped, useDragOrder, useFocusAfter } from "./use-drag-order.tsx";
import { addView, changeView, patchOf, type ViewHandle } from "./view-changes.ts";

const platform = detectPlatform();

/** A View as its tile draws it, with what the tile says over it. */
export interface DrawnTile extends ViewHandle {
  name: ReactNode;
  /** For its "…". */
  items: readonly TreeMenuItem[];
}

/** What a View has of its own as a tile of a dashboard. */
export interface OnDashboard extends Pick<DrawnTile, "name" | "items"> {
  /** The dashboard, whose filter counts here too. */
  view: View;
  /** The rows that fit that one. */
  rows: readonly Page[];
  /** Which those are isn't known yet. */
  unsure: boolean;
  /** The Page in whose text the dashboard stands. */
  page: ThisPage | undefined;
}

/** These say what they have in half of the width; the others get all of it to begin with. */
const fitHalf: readonly ViewLayout[] = ["list", "figures", "chart"];
const tileFor = ({ id, layout }: View) => ({ view: id, wide: !fitHalf.includes(layout) });

export function ViewDashboard({
  page,
  setup,
  view,
  change,
  narrow,
  inPage,
  draw,
}: ViewHandle &
  Pick<OpenDatabase, "setup"> & {
    /** The Database's Page. */
    page: Page;
    narrow: boolean;
    /** Whether it stands in a Page's text, where another one can show the same Views. */
    inPage: boolean;
    draw: (tile: DrawnTile) => ReactNode;
  }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const stays = useSetupStays();
  const list = useRef<HTMLUListElement>(null);
  const shown = tilesOf(setup, view);
  const tiles = shown.map(({ tile }) => tile);
  const ids = tiles.map((tile) => tile.view);
  /** What is folded or picked in one where nothing is kept, for as long as it shows. */
  const [asRead, setAsRead] = useState<Record<string, ViewPatch>>({});

  const place = (id: string, before: string | null) =>
    change({ tiles: inFrontOf(ids, id, before).map((each) => tiles[ids.indexOf(each)]!) });
  const order = useDragOrder({ ids, across: !narrow, withheld: stays, place });
  const focusAfter = useFocusAfter(ids);
  const step = (id: string, by: 1 | -1) => {
    const before = stepped(ids, id, by);
    if (before === undefined) return;
    focusAfter(() => list.current?.querySelector<HTMLElement>(`[data-tile="${id}"]`));
    order.glides();
    place(id, before);
  };
  const onKeyDown = (id: string) => (event: KeyboardEvent) => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!by || !event.altKey || stays) return;
    event.preventDefault();
    step(id, by);
  };
  const itemsOf = (id: string, wide: boolean): TreeMenuItem[] => [
    {
      label: t("databases.view.tiles.open"),
      run: () => void router.navigate(pagePlaceLink(page, { view: id })),
    },
    ...(stays ? [] : changesOf(id, wide)),
  ];
  const changesOf = (id: string, wide: boolean): TreeMenuItem[] => [
    ...(narrow
      ? []
      : [
          {
            label: t("databases.view.tiles.wide"),
            picked: wide,
            run: () =>
              change({
                tiles: tiles.map((tile) => (tile.view === id ? { ...tile, wide: !wide } : tile)),
              }),
          },
        ]),
    {
      label: t("databases.view.left"),
      keys: formatChord("Alt+ArrowLeft", platform),
      withheld: ids[0] === id ? t("databases.view.first") : null,
      run: () => step(id, -1),
    },
    {
      label: t("databases.view.right"),
      keys: formatChord("Alt+ArrowRight", platform),
      withheld: ids.at(-1) === id ? t("databases.view.last") : null,
      run: () => step(id, 1),
    },
    {
      label: t("databases.view.tiles.remove"),
      separated: true,
      run: () => change({ tiles: tiles.filter((tile) => tile.view !== id) }),
    },
  ];
  const others = viewsForTiles(setup).filter(({ id }) => id !== view.id && !ids.includes(id));
  return (
    <div className="flex flex-col items-start gap-3 pb-2">
      {shown.length === 0 && (
        <p className="pt-3 text-row text-muted-foreground">
          {t(stays ? "databases.view.tiles.noneToRead" : "databases.view.tiles.none")}
        </p>
      )}
      {shown.length > 0 && (
        <ul
          ref={list}
          aria-label={t("databases.view.tiles.list", { view: view.name })}
          className={cn("grid w-full gap-3", narrow ? "grid-cols-1" : "grid-cols-2")}
        >
          {shown.map(({ tile, view: own }) => (
            <li
              key={own.id}
              {...order.target(own.id)}
              className={cn(
                "relative min-w-0 rounded-xl border p-3 pb-1",
                tile.wide && !narrow && "col-span-2",
                order.isDragged(own.id) && "opacity-50",
              )}
            >
              <DropLine across={!narrow} edge={order.lineAt(own.id)} />
              {draw({
                view: {
                  ...own,
                  ...asRead[own.id],
                  id: inPage ? `${view.id} ${own.id}` : own.id,
                },
                change: stays
                  ? (to) =>
                      setAsRead((now) => ({
                        ...now,
                        [own.id]: { ...now[own.id], ...patchOf({ ...own, ...now[own.id] }, to) },
                      }))
                  : (to) => void changeView(queryClient, page.id, own, to),
                name: (
                  <div
                    {...order.source(own.id)}
                    className="flex min-w-0 flex-1 items-center self-stretch"
                  >
                    <Link
                      {...pagePlaceLink(page, { view: own.id })}
                      data-tile={own.id}
                      // The tile is dragged, not the way to its View.
                      draggable={false}
                      title={own.name}
                      onKeyDown={onKeyDown(own.id)}
                      className="flex min-w-0 items-center gap-1.5 rounded-md text-row font-medium text-strong underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
                    >
                      <LayoutSign layout={own.layout} />
                      <span className="truncate">{own.name}</span>
                    </Link>
                  </div>
                ),
                items: itemsOf(own.id, tile.wide),
              })}
            </li>
          ))}
        </ul>
      )}
      {!stays && (
        <AddTile
          views={others}
          first={shown.length === 0}
          add={(added) => change({ tiles: [...tiles, tileFor(added)] })}
          make={(layout) => addView(queryClient, page.id, layout)}
        />
      )}
    </div>
  );
}

/** One of the other Views, or a new one, which the Database has from then on. */
function AddTile({
  views,
  first,
  add,
  make,
}: {
  views: readonly View[];
  /** It is all there is to press yet. */
  first: boolean;
  add: (view: View) => void;
  make: (layout: ViewLayout) => Promise<View | null>;
}) {
  const [making, setMaking] = useState(false);
  const makeOne = async (layout: ViewLayout) => {
    setMaking(true);
    const made = await make(layout);
    setMaking(false);
    if (made) add(made);
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant={first ? "outline" : "ghost"}
          size={first ? "default" : "sm"}
          disabled={making}
        >
          <Plus />
          {t("databases.view.add")}
        </Button>
      </DropdownMenuTrigger>
      <TreeDropdownItems
        align="start"
        items={[
          ...views.map((view) => ({
            label: view.name,
            icon: <LayoutSign layout={view.layout} />,
            run: () => add(view),
          })),
          {
            label: t("databases.view.tiles.new"),
            separated: true,
            choices: viewLayouts
              .filter((layout) => layout !== "dashboard")
              .map((layout) => ({
                label: layoutName(layout),
                icon: <LayoutSign layout={layout} />,
                run: () => void makeOne(layout),
              })),
          },
        ]}
      />
    </DropdownMenu>
  );
}

const DrawDashboard = ({ page, database, view, change, narrow, inPage, drawTile }: ToDraw) => (
  <ViewDashboard
    {...{ page, setup: database.setup, view, change, narrow, inPage }}
    draw={drawTile}
  />
);

export const dashboardLayout: Layout = {
  stands: () => standsByNothing,
  through: withoutRows,
  hasNoColours: true,
  Draw: DrawDashboard,
};
