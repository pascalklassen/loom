// The Views over a Database's rows, on its own page and in another Page's text: a press shows
// one, "+" makes one more. The arrows go from one to the next, Alt and an arrow or dragging
// puts it in order, and a phone does that from the View's "…". Whoever shows them says where
// they are kept.

import { viewLayouts, type View, type ViewLayout } from "@loom/contract";
import { layoutName, viewNameTrouble } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { TreeDropdownItems, type MenuOfChoices, type TreeMenuItem } from "../shell/tree-menu.tsx";
import { LayoutSign } from "./layout-signs.tsx";
import { OtherName } from "./name-field.tsx";
import { useSetupStays } from "./only-to-read.ts";
import { PillLine, pillMark } from "./pill-line.tsx";
import { DropLine, stepped, useDragOrder, useFocusAfter } from "./use-drag-order.tsx";

const platform = detectPlatform();

/** The Views over the rows, and what is to say about the one that shows beside its own settings. */
export interface ViewTabs {
  pills: ReactNode;
  /** For its "…": its name, its place, and Delete. */
  items: TreeMenuItem[];
  /** The way to the others where the pills don't show; null without any others. */
  menu: MenuOfChoices | null;
  /** The name of the one that shows, where there are others: on paper it stands for the pills. */
  shownName: string | null;
}

/** The Views that stand beside each other, wherever they are kept, and what the person does with them. */
export interface ViewsBeside {
  /** In their order. */
  views: readonly Pick<View, "id" | "name">[];
  /** The one that shows. */
  shown: string;
  show: (viewId: string) => void;
  /** What a screen reader calls all of them. */
  label: string;
  /** Makes one more, and gives its id; null when that failed, which it says. */
  add: (layout: ViewLayout) => Promise<string | null>;
  /** Further ways to one more, in the menu of "+" after the layouts. */
  copies?: { label: string; views: readonly View[]; add: (from: View) => Promise<string | null> };
  rename: (viewId: string, name: string) => void;
  /** Puts one in front of another, or with null last. The one that shows goes on showing. */
  place: (viewId: string, before: string | null) => void;
  remove: (viewId: string) => void;
  /** Why the last one can't be deleted; null where it goes with what it stands in. */
  keepsOne: string | null;
}

export function useViewTabs({
  views,
  shown,
  show,
  label,
  add,
  copies,
  rename,
  place,
  remove,
  keepsOne,
}: ViewsBeside): ViewTabs {
  const stays = useSetupStays();
  const ids = views.map(({ id }) => id);
  const pills = useRef<HTMLDivElement>(null);
  const pillOf = (id: string) =>
    pills.current?.querySelector<HTMLElement>(`[data-view="${id}"]`) ?? null;
  const toFocus = useRef<string | null>(null);
  const pillThatShows = () => pills.current?.querySelector<HTMLElement>("[aria-selected=true]");
  const [renaming, setRenaming] = useState<{ id: string; at: HTMLElement; isNew: boolean }>();
  const [adding, setAdding] = useState(false);
  /** It was just made, and gets its name once its pill is there. */
  const toName = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = toName.current;
    const at = id && pillOf(id);
    if (!at) return;
    toName.current = null;
    setRenaming({ id, at, isNew: true });
  });
  // An id can be a place, so the names say that the order is another one.
  const focusAfter = useFocusAfter(views.map(({ id, name }) => `${id} ${name}`));
  const addOne = async (making: Promise<string | null>) => {
    setAdding(true);
    const added = await making;
    setAdding(false);
    if (added === null) return;
    toName.current = added;
    show(added);
  };

  const step = (by: 1 | -1) => {
    const before = stepped(ids, shown, by);
    if (before === undefined) return;
    focusAfter(pillThatShows);
    order.glides();
    place(shown, before);
  };
  const order = useDragOrder({ ids, across: true, withheld: stays, place });
  const onKeyDown = (event: KeyboardEvent) => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    if (event.altKey) return stays ? undefined : step(by);
    const next = ids[ids.indexOf(shown) + by];
    if (next === undefined) return;
    show(next);
    // One in the menu is drawn once it shows.
    if (pillOf(next)?.closest("[hidden]")) toFocus.current = next;
    else pillOf(next)?.focus();
  };
  const renamed = views.find(({ id }) => id === renaming?.id);
  const closeRenaming = () => setRenaming(undefined);

  const addButton = !stays && (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("databases.view.add")}
          title={t("databases.view.add")}
          className="-ml-7.5 group-data-one-line/pills:ml-0 touch:group-data-one-line/pills:ml-0 touch:-ml-11.5"
          disabled={adding}
        >
          <Plus />
        </Button>
      </DropdownMenuTrigger>
      <TreeDropdownItems
        align="start"
        items={[
          ...viewLayouts.map((layout) => ({
            label: layoutName(layout),
            icon: <LayoutSign layout={layout} />,
            run: () => void addOne(add(layout)),
          })),
          ...(copies && copies.views.length > 0
            ? [
                {
                  label: copies.label,
                  separated: true,
                  choices: copies.views.map((from) => ({
                    label: from.name,
                    icon: <LayoutSign layout={from.layout} />,
                    run: () => void addOne(copies.add(from)),
                  })),
                },
              ]
            : []),
        ]}
      />
    </DropdownMenu>
  );

  return {
    menu:
      views.length > 1
        ? {
            label: t("databases.view.views"),
            choices: views.map(({ id, name }) => ({
              label: name,
              picked: id === shown,
              run: () => show(id),
            })),
          }
        : null,
    shownName: views.length > 1 ? (views.find(({ id }) => id === shown)?.name ?? null) : null,
    pills: (
      <PillLine line={pills} {...{ views, shown, show, toFocus, add: addButton }}>
        <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="contents">
          {views.map(({ id, name }, index) => (
            <span
              key={id}
              role="presentation"
              // In a Page's text the grip stands beside it (pages/block-grip.tsx).
              {...(index === 0 && { "data-first-line": "" })}
              {...pillMark(id)}
              className={cn(
                "relative flex max-w-full min-w-0",
                // The last one keeps room for "+", which never goes on to a line alone. By its
                // place among them, as the copy of a dragged one stands after it for a while.
                !stays &&
                  index === views.length - 1 &&
                  "mr-7.5 touch:mr-11.5 group-data-one-line/pills:mr-0 touch:group-data-one-line/pills:mr-0",
                order.isDragged(id) && "opacity-50",
              )}
              {...order.target(id)}
            >
              <DropLine across edge={order.lineAt(id)} />
              <Button
                variant="pill"
                size="pill"
                role="tab"
                data-view={id}
                aria-selected={id === shown}
                tabIndex={id === shown ? 0 : -1}
                title={name}
                className="max-w-56 min-w-0 shrink"
                {...order.source(id)}
                onClick={() => show(id)}
              >
                <span className="truncate">{name}</span>
              </Button>
            </span>
          ))}
        </div>
        {renaming && renamed && (
          <Panel
            key={renamed.id}
            open
            anchor={renaming.at}
            title={t(renaming.isNew ? "databases.view.new" : "databases.view.renameThis")}
            onClose={closeRenaming}
          >
            <OtherName
              name={renamed.name}
              whole={renaming.isNew}
              troubleWith={(name) => viewNameTrouble(name, { views }, renamed.id)}
              keep={(name) => rename(renamed.id, name)}
              close={closeRenaming}
            />
          </Panel>
        )}
      </PillLine>
    ),
    items: [
      {
        label: t("databases.view.rename"),
        separated: true,
        run: () => setRenaming({ id: shown, at: pillOf(shown)!, isNew: false }),
      },
      ...(views.length === 1 && keepsOne === null
        ? []
        : [
            {
              label: t("databases.view.left"),
              keys: formatChord("Alt+ArrowLeft", platform),
              withheld: ids[0] === shown ? t("databases.view.first") : null,
              run: () => step(-1),
            },
            {
              label: t("databases.view.right"),
              keys: formatChord("Alt+ArrowRight", platform),
              withheld: ids.at(-1) === shown ? t("databases.view.last") : null,
              run: () => step(1),
            },
            {
              label: t("databases.view.delete"),
              separated: true,
              withheld: views.length === 1 ? keepsOne : null,
              run: () => {
                focusAfter(pillThatShows);
                remove(shown);
              },
            },
          ]),
    ],
  };
}
