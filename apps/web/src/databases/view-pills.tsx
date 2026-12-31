// The Views of a Database over its rows: a press shows one, "+" makes one more. The
// arrows go from one to the next, Alt and an arrow or dragging puts it in order, and a
// phone does that from the View's "…".

import { viewLayouts, type View, type ViewLayout } from "@loom/contract";
import { layoutName, viewNameTrouble, viewsOf } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { TreeDropdownItems, type TreeMenuItem } from "../shell/tree-menu.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { LayoutSign } from "./layout-signs.tsx";
import { OtherName } from "./name-field.tsx";
import { DropLine, stepped, useDragOrder, useFocusAfter } from "./use-drag-order.tsx";
import { addView, changeView, removeView } from "./view-changes.ts";

const platform = detectPlatform();

/** What is the Database's to say about the View that shows, not the View's own. */
export interface ViewTabs {
  pills: ReactNode;
  /** For its "…": its name, its place, and Delete. */
  items: TreeMenuItem[];
}

export function useViewTabs({
  databaseId,
  setup,
  view,
  show,
}: {
  databaseId: string;
  setup: OpenDatabase["setup"];
  /** The one that shows. */
  view: View;
  show: (viewId: string) => void;
}): ViewTabs {
  const queryClient = useQueryClient();
  const views = viewsOf(setup);
  const ids = views.map(({ id }) => id);
  const pills = useRef<HTMLDivElement>(null);
  const pillOf = (id: string) =>
    pills.current?.querySelector<HTMLElement>(`[data-view="${id}"]`) ?? null;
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
  const focusAfter = useFocusAfter(ids);
  const add = async (layout: ViewLayout) => {
    setAdding(true);
    const added = await addView(queryClient, databaseId, layout);
    setAdding(false);
    if (!added) return;
    toName.current = added.id;
    show(added.id);
  };

  const place = (id: string, before: string | null) => {
    const moved = views.find((each) => each.id === id);
    if (!moved) return;
    // The one that shows goes on showing, also when it was only the first.
    show(view.id);
    void changeView(queryClient, databaseId, moved, { before });
  };
  const step = (by: 1 | -1) => {
    const before = stepped(ids, view.id, by);
    if (before === undefined) return;
    focusAfter(() => pillOf(view.id));
    place(view.id, before);
  };
  const order = useDragOrder({ ids, across: true, place });
  const onKeyDown = (event: KeyboardEvent) => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    event.preventDefault();
    if (event.altKey) return step(by);
    const next = ids[ids.indexOf(view.id) + by];
    if (next === undefined) return;
    show(next);
    pillOf(next)?.focus();
  };
  const renamed = views.find(({ id }) => id === renaming?.id);
  const closeRenaming = () => setRenaming(undefined);

  return {
    pills: (
      <div ref={pills} className="flex min-w-0 flex-wrap items-center gap-x-0.5 gap-y-1.5">
        <div
          role="tablist"
          aria-label={t("databases.view.views")}
          onKeyDown={onKeyDown}
          className="contents"
        >
          {views.map(({ id, name }) => (
            <span
              key={id}
              role="presentation"
              className={cn(
                // The last one keeps room for "+", which never goes on to a line alone.
                "relative flex max-w-full last:mr-7.5 last:touch:mr-11.5",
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
                aria-selected={id === view.id}
                tabIndex={id === view.id ? 0 : -1}
                title={name}
                className="max-w-56"
                {...order.source(id)}
                onClick={() => show(id)}
              >
                <span className="truncate">{name}</span>
              </Button>
            </span>
          ))}
        </div>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("databases.view.add")}
              title={t("databases.view.add")}
              className="-ml-7.5 touch:-ml-11.5"
              disabled={adding}
            >
              <Plus />
            </Button>
          </DropdownMenuTrigger>
          <TreeDropdownItems
            align="start"
            items={viewLayouts.map((layout) => ({
              label: layoutName(layout),
              icon: <LayoutSign layout={layout} />,
              run: () => void add(layout),
            }))}
          />
        </DropdownMenu>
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
              troubleWith={(name) => viewNameTrouble(name, setup, renamed.id)}
              keep={(name) => void changeView(queryClient, databaseId, renamed, { name })}
              close={closeRenaming}
            />
          </Panel>
        )}
      </div>
    ),
    items: [
      {
        label: t("databases.view.rename"),
        separated: true,
        run: () => setRenaming({ id: view.id, at: pillOf(view.id)!, isNew: false }),
      },
      {
        label: t("databases.view.left"),
        keys: formatChord("Alt+ArrowLeft", platform),
        withheld: ids[0] === view.id ? t("databases.view.first") : null,
        run: () => step(-1),
      },
      {
        label: t("databases.view.right"),
        keys: formatChord("Alt+ArrowRight", platform),
        withheld: ids.at(-1) === view.id ? t("databases.view.last") : null,
        run: () => step(1),
      },
      {
        label: t("databases.view.delete"),
        separated: true,
        withheld: views.length === 1 ? t("databases.view.keepsOne") : null,
        run: () => {
          focusAfter(() => pills.current?.querySelector<HTMLElement>("[aria-selected=true]"));
          void removeView(queryClient, databaseId, view);
        },
      },
    ],
  };
}
