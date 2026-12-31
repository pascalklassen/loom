// A tree of the sidebar, the Projects' or the Favourites': any kind of thing as
// a row, with what is under it. What the rows are is `tree-nodes.tsx`'s; this
// draws them, marks where the person is, folds, drags and hears the keyboard,
// the same for each.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Fold } from "@loom/ui/components/fold";
import { Gliding } from "@loom/ui/components/gliding";
import { cn } from "@loom/ui/lib/class-names";
import { settling } from "@loom/ui/lib/motion";
import { Link, useRouter, type NavigateOptions } from "@tanstack/react-router";
import { ChevronRight, Ellipsis, Plus } from "lucide-react";
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useDragging, type Dragging } from "../dragging/use-dragging.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { useSettings } from "../settings/settings-query.ts";
import { useDockApi } from "../workbench/dock-api.ts";
import { copyLinkItem } from "./copy-link.ts";
import { elsewhereItems } from "./open-in-window.ts";
import { useFavourite } from "./favourites.ts";
import { sameCode } from "./links.ts";
import { useSidebar } from "./sidebar-store.ts";
import { onTreeKeyDown } from "./tree-keys.ts";
import {
  TreeContextMenu,
  TreeDropdownItems,
  type TreeMenuItem,
  type TreeMenuLine,
} from "./tree-menu.tsx";
import { useTreeStore, type DropSpot } from "./tree-store.ts";

export interface TreeNode {
  /** The thing's step in the trail (`step` in trail.ts), or a key of the row's own. */
  key: string;
  title: string;
  icon: ReactNode;
  link: NavigateOptions;
  /** The row's end: how the thing is doing, in one mark with a name. */
  mark?: ReactNode;
  /** What "…" offers, beyond moving the row, Favourites and copying its link. */
  menu?: TreeMenuItem[];
  /** What "+" makes under it: one thing at once, several from a menu. */
  add?: { label: string; items: TreeMenuLine[] };
  /** The rows under it. A row with none has nothing to fold. */
  children?: TreeNode[];
  /** Whether they show until the person folds them. */
  unfoldedAtFirst?: boolean;
  /** Set when the person orders the row among its like. */
  order?: {
    /** Rows of one group trade places by dragging; a Page's is `draggedPages`. */
    group: string;
    /** Puts the row with this key just before or after this one. */
    drop?: (key: string, edge: "before" | "after") => void;
    up?: () => void;
    down?: () => void;
    /** Asks where else it should go. */
    to?: () => void;
    /** Puts a copy right after it. */
    copy?: TreeMenuItem;
  };
  /**
   * What dropping a Page on the row does, the Page by its row's key: into what the
   * row is, or just before or after it. Nothing where that can't be.
   */
  takesPage?: (key: string, spot: DropSpot) => (() => void) | undefined;
}

/** The group of the Pages' rows, which go anywhere a Page can. */
export const draggedPages = "pages";

export function Tree({
  name,
  nodes,
  trail,
}: {
  /** The store keeps each tree's Tab stop by it. */
  name: "projects" | "favorites";
  nodes: TreeNode[];
  /** The way to the place that shows, as far as this tree marks a row for it. */
  trail: readonly string[];
}) {
  const list = useRef<HTMLUListElement>(null);
  const drag = use(TreeDragContext)!;
  const unfolded = useSidebar((state) => state.unfolded);
  const setUnfolded = useSidebar((state) => state.setUnfolded);
  const current = useTreeStore((state) => state.current[name]);
  const keybindings = useSettings()?.keybindings;
  const moveKeys = {
    up: shortcutLabel("tree.moveUp", keybindings),
    down: shortcutLabel("tree.moveDown", keybindings),
    to: shortcutLabel("page.move", keybindings),
  };
  const isUnfolded = (node: TreeNode) => unfolded[node.key] ?? node.unfoldedAtFirst ?? false;

  // Going to a place shows its row: what it is under unfolds.
  const above = trail.slice(0, -1).join(" ");
  useEffect(() => {
    if (above) useSidebar.getState().setUnfolded(above.split(" "), true);
  }, [above]);

  const shown = rowsOf(nodes, isUnfolded);
  // The nearest row to the place: its own, else the closest one above it that shows.
  const marked = trail.findLast((key) => shown.some((node) => node.key === key)) ?? null;

  // One Tab stop: the marked row, until the person moves; a row that went hands it on.
  const held = shown.some((node) => node.key === current) ? current : null;
  const stop = held ?? marked ?? shown[0]?.key ?? null;

  // A row that goes while it has the focus, itself or in its menu, hands it to the one in its place.
  const focused = useRef<string | null>(null);
  const before = useRef(shown);
  useLayoutEffect(() => {
    const at = before.current.findIndex(({ key }) => key === focused.current);
    before.current = shown;
    if (at === -1 || shown.some(({ key }) => key === focused.current)) return;
    focused.current = null;
    const next = shown[Math.min(at, shown.length - 1)]?.key;
    if (next) rowIn(list.current, next)?.focus();
  });

  // For the actions that move the row with the focus.
  useLayoutEffect(() => {
    useTreeStore
      .getState()
      .setOrders(
        name,
        new Map(shown.flatMap(({ key, order }) => (order ? [[key, gliding(order, drag)]] : []))),
      );
  });
  useLayoutEffect(() => () => useTreeStore.getState().setOrders(name, new Map()), [name]);

  // A place reached some other way (the palette, a link) brings its row into view;
  // one opened from the other tree leaves the row that was pressed where it is.
  useLayoutEffect(() => {
    if (!marked) return;
    useTreeStore.getState().setCurrent(name, marked);
    const pressed = document.activeElement?.closest("[data-tree]");
    if (pressed && pressed !== list.current) return;
    const show = () => rowIn(list.current, marked)?.scrollIntoView({ block: "nearest" });
    show();
    // What it is under may still unfold, and have no room yet to scroll to.
    void (list.current && settling(list.current))?.then(show);
  }, [name, marked]);

  return (
    // Rows that a change brings, takes or moves; folding has a motion of its own.
    <Gliding
      when={rowsOf(nodes, () => true).map(({ key }) => key)}
      of={() => rowsIn(list.current)}
      room={() => list.current}
    >
      <ul
        ref={list}
        data-tree={name}
        aria-label={t(`shell.${name}`)}
        // A Project stands apart from the next with all that is under it.
        className={cn("flex flex-col", name === "projects" ? "gap-1.5" : "gap-px")}
        onKeyDown={(event) =>
          onTreeKeyDown(event, { setUnfolded: (key, to) => setUnfolded([key], to) })
        }
        onFocusCapture={() => (focused.current = null)}
        onBlur={() => (focused.current = null)}
        onFocus={(event) => {
          const key = (event.target as HTMLElement).dataset["treeItem"];
          if (key) useTreeStore.getState().setCurrent(name, key);
        }}
      >
        {nodes.map((node) => (
          <Row
            key={node.key}
            node={node}
            isUnfolded={isUnfolded}
            marked={marked}
            at={trail.at(-1)}
            top={trail[0]}
            stop={stop}
            moveKeys={moveKeys}
            // The innermost row hears of it first; those it is in, after it.
            onFocused={(key) => (focused.current ??= key)}
          />
        ))}
      </ul>
    </Gliding>
  );
}

const rowsIn = (list: HTMLElement | null) => list?.querySelectorAll<HTMLElement>("[data-tree-row]");

const rowIn = (list: HTMLElement | null, key: string) =>
  list?.querySelector<HTMLElement>(`[data-tree-item="${CSS.escape(key)}"]`);

/** Every row that shows, from the top. */
function rowsOf(nodes: readonly TreeNode[], isUnfolded: (node: TreeNode) => boolean): TreeNode[] {
  return nodes.flatMap((node) => [
    node,
    ...(node.children && isUnfolded(node) ? rowsOf(node.children, isUnfolded) : []),
  ]);
}

interface RowProps {
  node: TreeNode;
  isUnfolded: (node: TreeNode) => boolean;
  /** The row that stands for where the person is. */
  marked: string | null;
  /** The place itself, which may have no row. */
  at: string | undefined;
  /** What the place is under, or is: the Project in use. */
  top: string | undefined;
  /** The row Tab lands on. */
  stop: string | null;
  /** The shortcuts that move a row, for its menu. */
  moveKeys: { up: string | null; down: string | null; to: string | null };
  /** Hears that a row, or a menu of its, has the focus. */
  onFocused: (key: string) => void;
}

function Row({ node, ...tree }: RowProps) {
  const { key, title, children } = node;
  const router = useRouter();
  const setUnfolded = useSidebar((state) => state.setUnfolded);
  const favourite = useFavourite(key);
  // Code's tabs show, so the place itself is a Code.
  const docked = useDockApi((state) => state.api !== null);
  const holds = children !== undefined && children.length > 0;
  const unfolded = holds && tree.isUnfolded(node);
  const drag = useRowDrag(node, unfolded);
  const trees = use(TreeDragContext)!;
  const order = node.order && gliding(node.order, trees);
  const listId = `under-${key}`;
  const tabIndex = tree.stop === key ? 0 : -1;
  const menu: TreeMenuLine[] = [
    ...(node.add?.items ?? []),
    ...(node.order
      ? [
          {
            label: t("shell.moveUp"),
            run: () => order?.up?.(),
            withheld: node.order.up ? null : t("shell.atTop"),
            keys: tree.moveKeys.up,
            separated: true,
          },
          {
            label: t("shell.moveDown"),
            run: () => order?.down?.(),
            withheld: node.order.down ? null : t("shell.atBottom"),
            keys: tree.moveKeys.down,
          },
        ]
      : []),
    ...(node.order?.to
      ? [{ label: t("shell.moveTo"), run: node.order.to, keys: tree.moveKeys.to }]
      : []),
    ...(node.order?.copy ? [node.order.copy] : []),
    ...(favourite
      ? [
          {
            label: favourite.is ? t("shell.removeFavorite") : t("shell.addFavorite"),
            run: favourite.toggle,
            separated: true,
          },
        ]
      : []),
    ...[...elsewhereItems(router, node.link), copyLinkItem(router, node.link)].map(
      (item, index) => ({ ...item, separated: !favourite && index === 0 }),
    ),
    ...(node.menu ?? []),
  ];

  return (
    <li className="relative" onFocus={() => tree.onFocused(key)} {...drag.target}>
      {drag.spot && drag.spot !== "into" && <DropLine edge={drag.spot} />}
      <TreeContextMenu items={menu} label={t("shell.moreFor", { title })}>
        <div
          {...drag.row}
          data-tree-row=""
          data-marked={tree.marked === key || undefined}
          data-drop-into={drag.spot === "into" || undefined}
          data-faint={drag.isDragged || undefined}
          className="group/row flex h-row items-center rounded-lg pr-1 touch:pr-0 hover:bg-accent keys:has-[[data-tree-item]:focus-visible]:ring-2 keys:has-[[data-tree-item]:focus-visible]:ring-ring data-marked:chosen-row data-drop-into:bg-selected data-faint:opacity-50"
        >
          {holds && (
            // The whole of the row before its icon, so that it is hard to miss.
            <button
              type="button"
              tabIndex={-1}
              aria-label={t(unfolded ? "shell.fold" : "shell.unfold", { title })}
              aria-expanded={unfolded}
              aria-controls={unfolded ? listId : undefined}
              onClick={() => setUnfolded([key], !unfolded)}
              className="group/fold flex h-full w-8 shrink-0 items-center justify-center text-muted-foreground outline-none touch:w-10"
            >
              <span className="flex size-6 items-center justify-center rounded-md group-hover/fold:bg-accent group-focus-visible/fold:ring-2 group-focus-visible/fold:ring-ring">
                <ChevronRight
                  aria-hidden
                  className={cn("size-3.5 transition-transform", unfolded && "rotate-90")}
                />
              </span>
            </button>
          )}
          <Link
            {...node.link}
            {...(docked && tree.at === key ? sameCode : {})}
            // The place itself is the page; a row above it only holds it.
            activeOptions={{
              exact: true,
              includeSearch: false,
              includeHash: node.link.hash !== undefined,
            }}
            aria-current={tree.marked === key && tree.at !== key ? "true" : undefined}
            aria-expanded={holds ? unfolded : undefined}
            aria-controls={unfolded ? listId : undefined}
            title={title}
            draggable={false}
            tabIndex={tabIndex}
            data-tree-item={key}
            className={cn(
              "flex h-full min-w-0 flex-1 items-center gap-2 text-row outline-none [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground",
              // With nothing to fold, an arrow's room is the way to the place too.
              !holds && "pl-8 touch:pl-10",
            )}
          >
            {node.icon}
            <span className={cn("min-w-0 truncate", tree.top === key && "font-medium")}>
              {title}
            </span>
          </Link>
          {node.mark && (
            <span className="flex w-6 shrink-0 items-center justify-center">{node.mark}</span>
          )}
          <RowActions node={node} menu={menu} tabIndex={tabIndex} />
        </div>
      </TreeContextMenu>
      {holds && (
        <Fold open={unfolded}>
          <ul
            id={listId}
            aria-label={t("shell.in", { title })}
            className="flex flex-col gap-px pt-px pl-3"
          >
            {children.map((child) => (
              <Row key={child.key} node={child} {...tree} />
            ))}
          </ul>
        </Fold>
      )}
    </li>
  );
}

/**
 * "…" and "+" at the row's very end, after its mark, while the pointer or the focus is on
 * the row or a menu of theirs is open. They take no room until then, but the focus can go back to
 * them. A finger gets "…" alone, always: its menu makes what "+" makes.
 */
function RowActions({
  node,
  menu,
  tabIndex,
}: {
  node: TreeNode;
  menu: TreeMenuLine[];
  tabIndex: number;
}) {
  const { title, add } = node;
  const [only, ...more] = add?.items ?? [];
  const plus = (
    <Button
      variant="ghost"
      size="icon-xs"
      tabIndex={tabIndex}
      aria-label={add?.label}
      onClick={only && "run" in only && more.length === 0 ? only.run : undefined}
    >
      <Plus />
    </Button>
  );
  return (
    <span className="flex max-w-0 shrink-0 items-center overflow-hidden opacity-0 group-focus-within/row:max-w-none group-focus-within/row:overflow-visible group-focus-within/row:opacity-100 group-hover/row:max-w-none group-hover/row:overflow-visible group-hover/row:opacity-100 has-data-[state=open]:max-w-none has-data-[state=open]:overflow-visible has-data-[state=open]:opacity-100 touch:max-w-none touch:overflow-visible touch:opacity-100">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            tabIndex={tabIndex}
            aria-label={t("shell.moreFor", { title })}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <TreeDropdownItems items={menu} />
      </DropdownMenu>
      {add && (
        <span className="flex touch:hidden">
          {more.length === 0 ? (
            plus
          ) : (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>{plus}</DropdownMenuTrigger>
              <TreeDropdownItems items={add.items} />
            </DropdownMenu>
          )}
        </span>
      )}
    </span>
  );
}

/** Where a dragged row would go: at an edge of the row with this key, or into it. */
interface DropAt {
  key: string;
  spot: DropSpot;
}
interface TreeDrag extends Omit<Dragging<DropAt>, "source"> {
  source: (id: string, group: string) => ReturnType<Dragging<DropAt>["source"]>;
  /** What is dragged is of this group. */
  isOf: (group: string | undefined) => boolean;
  /** What a drop does where the row now would go. */
  runs: (run: () => void) => void;
}
const TreeDragContext = createContext<TreeDrag | null>(null);

/** The trees in it can take each other's rows: a favourite goes into a Project too. */
export function DraggedAmongTrees({ children }: { children: ReactNode }) {
  const run = useRef<(() => void) | null>(null);
  const group = useRef<string | null>(null);
  const { source, ...drag } = useDragging<DropAt>({ drop: () => run.current?.() });
  const value: TreeDrag = {
    ...drag,
    source: (id, itsGroup) => {
      const { onPointerDown, ...of } = source(id);
      if (!onPointerDown) return of;
      return {
        ...of,
        onPointerDown: (event) => {
          group.current = itsGroup;
          onPointerDown(event);
        },
      };
    },
    isOf: (its) => its === group.current,
    runs: (next) => (run.current = next),
  };
  return <TreeDragContext value={value}>{children}</TreeDragContext>;
}

/** The same steps, and what they move glides. */
const gliding = (order: NonNullable<TreeNode["order"]>, { glides }: TreeDrag) => {
  const after = (step: (() => void) | undefined) =>
    step &&
    (() => {
      glides();
      step();
    });
  return { ...order, up: after(order.up), down: after(order.down) };
};

/**
 * Makes a row that has an order one to drag, and one to drop on: the whole of it for
 * its own group, the row itself for a Page.
 */
function useRowDrag({ key, order, takesPage }: TreeNode, unfolded: boolean) {
  const drag = use(TreeDragContext)!;
  const { aim, isDragged, isOf, runs } = drag;
  const lands = (spot: DropSpot, run: () => void): DropAt => {
    runs(run);
    return { key, spot };
  };
  const { drop } = order ?? {};
  return {
    isDragged: isDragged(key),
    spot: aim?.key === key ? aim.spot : null,
    row: {
      ...drag.place(key),
      ...(order && drag.source(key, order.group)),
      ...drag.target((id, event) => {
        if (id === key || !takesPage || !isOf(draggedPages)) return undefined;
        for (const spot of spotsOf(event)) {
          const run = spot === "after" && unfolded ? undefined : takesPage(id, spot);
          if (!run) continue;
          return lands(spot, () => {
            run();
            // So that it shows where it went.
            if (spot === "into") useSidebar.getState().setUnfolded([key], true);
          });
        }
        return undefined;
      }),
    },
    // The row with all that is under it, so a drop lands beside the whole of it.
    target: drag.target((id, event) => {
      if (id === key || !drop || !isOf(order?.group)) return undefined;
      const edge = edgeOf(event);
      return lands(edge, () => drop(id, edge));
    }),
  };
}

/**
 * Where on a row the pointer is, the likeliest first: near its edges beside it, else into it.
 * What follows an unfolded row is in it already, so its lower edge is the middle too.
 */
function spotsOf(event: PointerEvent<HTMLElement>): DropSpot[] {
  const rect = event.currentTarget.getBoundingClientRect();
  const down = (event.clientY - rect.top) / rect.height;
  return down < 0.25 ? ["before", "into"] : down > 0.75 ? ["after", "into"] : ["into"];
}

/** Which half the pointer is on: the top one drops before, the bottom one after. */
function edgeOf(event: PointerEvent<HTMLElement>): "before" | "after" {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
}

/** Where a drop would land: a line just above or below the row. */
function DropLine({ edge }: { edge: "before" | "after" }) {
  return (
    <span
      aria-hidden
      data-slot="landing"
      className={cn(
        "pointer-events-none absolute inset-x-1 z-20 h-1 rounded-full bg-landing",
        edge === "before" ? "-top-0.75" : "-bottom-0.75",
      )}
    />
  );
}
