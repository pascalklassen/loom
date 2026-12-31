// A column's name over a table, and what the person does with the column: a menu with
// its Property's panel, sorting, its place and width. Its name drags it, its edge
// makes it wider. The width belongs to the View; without one it fits what is in it.

import {
  narrowestColumn,
  titleColumn,
  widestColumn,
  type Property,
  type PropertyFit,
} from "@loom/contract";
import { canWrap, isSortable, shownType, sortWays } from "@loom/databases";
import { t } from "@loom/language";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import {
  use,
  useRef,
  useState,
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
} from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import {
  TreeDropdownItems,
  type MenuChoice,
  type MenuOfChoices,
  type TreeMenuItem,
} from "../shell/tree-menu.tsx";
import { inView } from "./at-view.ts";
import { BrokenSign, useWayBack, withWhy, type Broken } from "./broken-formula.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { removeProperty } from "./property-changes.ts";
import { nameOf } from "./property-panel.tsx";
import { DueSign, TypeSign } from "./property-types.tsx";
import type { DragOrder } from "./use-drag-order.tsx";
import { DropLine, stepped } from "./use-drag-order.tsx";
import { totalChoices } from "./use-totals.ts";
import type { ViewHandle } from "./view-changes.ts";

const platform = detectPlatform();
const widths = [
  ["fit", undefined],
  ["narrow", 112],
  ["medium", 176],
  ["wide", 304],
] as const;

/** Marks a column in the table's own head, whose width counts. */
export const columnMark = (column: string) => ({ "data-column": column });

/** What a column's width is set to, for its cell in that head. */
export const widthStyle = (width: number | undefined) =>
  width === undefined ? {} : { width, minWidth: width, maxWidth: width };

const widthChoices = ({ view, change }: ViewHandle, column: string): MenuChoice[] =>
  widths.map(([name, width]) => ({
    label: t(`databases.view.widths.${name}`),
    picked: view.widths[column] === width,
    run: () => change({ column: { id: column, width: width ?? null } }),
  }));

const nameClass =
  "flex min-h-7 w-full items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-accent touch:min-h-11";

/**
 * Opens its menu once it is let go, so that it can be dragged: the kit's trigger opens
 * as it is pressed, and no drag starts from there. So that one is told it is disabled,
 * and the button that it isn't.
 */
function MenuName({
  menu,
  children,
  onKeyDown,
  onPointerDown,
  ...props
}: Omit<ComponentProps<"button">, "type"> & { menu: ReactNode }) {
  const [open, setOpen] = useState(false);
  const wasOpen = useRef(false);
  if (use(OnlyToRead)) {
    return <span className={cn(props.className, "hover:bg-transparent")}>{children}</span>;
  }
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild disabled>
        <button
          type="button"
          disabled={false}
          data-disabled={undefined}
          {...props}
          onPointerDown={(event) => {
            onPointerDown?.(event);
            wasOpen.current = open;
          }}
          onClick={(event) => setOpen(event.detail === 0 || !wasOpen.current)}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            if (event.key !== "ArrowDown") return;
            event.preventDefault();
            setOpen(true);
          }}
        >
          {children}
        </button>
      </DropdownMenuTrigger>
      {menu}
    </DropdownMenu>
  );
}

/** Whether its long words go on in a next line; for a column that may have some. */
function wrapItem({ view, change }: ViewHandle, property: Property): TreeMenuItem[] {
  if (!canWrap(property)) return [];
  const { id } = property;
  const wrapped = view.wrapped.includes(id);
  return [
    {
      label: t("databases.view.wrap"),
      picked: wrapped,
      run: () => change({ column: { id, wrapped: !wrapped } }),
    },
  ];
}

/** The two ways to sort by a column alone; none for one that nothing is sorted by. */
function sortChoices({ view, change }: ViewHandle, property: Property): TreeMenuItem[] {
  if (!isSortable(property)) return [];
  const { id } = property;
  const sort = view.sorts.find((each) => each.property === id);
  return sortWays(property).map((label, index) => ({
    label,
    separated: index === 0,
    picked: sort !== undefined && sort.down === (index === 1),
    run: () => change({ sorts: [{ property: id, down: index === 1 }] }),
  }));
}

/** The titles' column: it is always there and always first, so nothing moves, hides or deletes it. */
export function TitleName({
  title,
  isEdited,
  edit,
  resize,
  ...handle
}: ViewHandle & {
  /** The titles as a Property (`askedTitle`). */
  title: Property;
  /** Its panel is open. */
  isEdited: boolean;
  edit: (at: HTMLElement) => void;
  resize: Resize;
}) {
  const items: (TreeMenuItem | MenuOfChoices)[] = [
    {
      label: t("databases.view.edit"),
      run: () => edit(inView(`[data-property-name="${titleColumn}"]`)!),
    },
    ...sortChoices(handle, title),
    totalChoices(handle, undefined)!,
    { label: t("databases.view.width"), choices: widthChoices(handle, titleColumn) },
    ...wrapItem(handle, title),
  ];
  return (
    <div className="relative min-w-0 px-0.5 py-1">
      <MenuName
        {...nameOf(titleColumn)}
        {...(isEdited ? { "aria-expanded": true } : {})}
        // It starts where the titles under it do.
        className={cn(nameClass, "px-1.5")}
        menu={<TreeDropdownItems align="start" items={items} />}
      >
        <span className="truncate">{title.name}</span>
      </MenuName>
      <ColumnEdge column={titleColumn} resize={resize} />
    </div>
  );
}

export function ColumnName({
  databaseId,
  property,
  ids,
  order,
  place,
  broken,
  isEdited,
  edit,
  focusAfter,
  resize,
  due,
  view,
  change,
}: ViewHandle & {
  databaseId: string;
  property: Property;
  /** Of the columns that show, in their order. */
  ids: readonly string[];
  order: DragOrder;
  place: (id: string, before: string | null) => void;
  /** It is a Formula that doesn't work any more. */
  broken: Broken | undefined;
  /** Its panel is open. */
  isEdited: boolean;
  /** Opens it, with what taking a broken one back would empty, if that is to be asked. */
  edit: (at: HTMLElement, asks?: PropertyFit) => void;
  focusAfter: (find: () => HTMLElement | null | undefined) => void;
  resize: Resize;
  /** What its menu has about the due date (`dueDateItems`). */
  due: readonly TreeMenuItem[];
}) {
  const queryClient = useQueryClient();
  const { id, name, type } = property;
  const button = () => inView(`[data-property-name="${id}"]`);
  const step = (by: 1 | -1) => {
    const before = stepped(ids, id, by);
    if (before === undefined) return;
    focusAfter(button);
    order.glides();
    place(id, before);
  };
  const isDue = due.some(({ picked }) => picked);
  /** Once it is gone. */
  const focusBeside = () => {
    const at = ids.indexOf(id);
    const beside = ids[at + 1] ?? ids[at - 1];
    focusAfter(() => inView(beside ? `[data-property-name="${beside}"]` : "[data-add-property]"));
  };
  const total = totalChoices({ view, change }, property);
  const back = useWayBack(broken);
  const items: (TreeMenuItem | MenuOfChoices)[] = [
    ...(back
      ? [
          {
            label: back.label,
            run: () => void back.go().then((asks) => asks && edit(button()!, asks)),
          },
        ]
      : []),
    { label: t("databases.view.edit"), separated: back !== undefined, run: () => edit(button()!) },
    ...sortChoices({ view, change }, property),
    ...(total ? [total] : []),
    ...due,
    {
      label: t("databases.view.left"),
      separated: true,
      keys: formatChord("Alt+ArrowLeft", platform),
      withheld: ids[0] === id ? t("databases.view.first") : null,
      run: () => step(-1),
    },
    {
      label: t("databases.view.right"),
      keys: formatChord("Alt+ArrowRight", platform),
      withheld: ids.at(-1) === id ? t("databases.view.last") : null,
      run: () => step(1),
    },
    { label: t("databases.view.width"), choices: widthChoices({ view, change }, id) },
    ...wrapItem({ view, change }, property),
    {
      label: t("databases.view.hide"),
      run: () => {
        focusBeside();
        change({ column: { id, shown: false } });
      },
    },
    {
      label: t("shell.delete"),
      separated: true,
      run: () => {
        focusBeside();
        void removeProperty(queryClient, databaseId, property);
      },
    },
  ];
  return (
    <div
      className={cn("relative min-w-0 px-0.5 py-1", order.isDragged(id) && "opacity-50")}
      {...order.target(id)}
    >
      <DropLine across edge={order.lineAt(id)} />
      <MenuName
        {...nameOf(id)}
        {...withWhy(property, broken)}
        {...order.source(id)}
        {...(isEdited ? { "aria-expanded": true } : {})}
        onKeyDown={(event) => {
          const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (!event.altKey || !by) return;
          event.preventDefault();
          step(by);
        }}
        className={cn(nameClass, shownType(property) === "number" && "justify-end")}
        menu={<TreeDropdownItems align="start" items={items} about={broken?.why} />}
      >
        {isDue ? <DueSign /> : <TypeSign type={type} />}
        <span className="truncate">{name}</span>
        <BrokenSign broken={broken} />
      </MenuName>
      <ColumnEdge column={id} resize={resize} />
    </div>
  );
}

/** A column that is being made wider by its edge. */
export interface Resize {
  /** Its cells give way to its width from now on. */
  started: (column: string) => void;
  /** Keeps the width it has now, or none when it stayed as it was. */
  ended: (column: string, width: number | null) => void;
  /** Its cell in the table's own head. */
  cellOf: (column: string) => HTMLElement | null;
}

/** With a pointer alone: "Width" in the menu does the same for a thumb and the keyboard. */
function ColumnEdge({ column, resize }: { column: string; resize: Resize }) {
  if (use(OnlyToRead)) return null;
  const start = (event: PointerEvent<HTMLSpanElement>) => {
    const cell = resize.cellOf(column);
    if (!cell || event.button !== 0) return;
    // It is no press on the name, nor a drag of it.
    event.preventDefault();
    const edge = event.currentTarget;
    const from = event.clientX;
    const was = Math.round(cell.getBoundingClientRect().width);
    let width = was;
    const show = () => Object.assign(cell.style, inPixels(width));
    edge.setPointerCapture(event.pointerId);
    edge.dataset["held"] = "";
    show();
    resize.started(column);
    const move = (now: globalThis.PointerEvent) => {
      const next = Math.round(was + now.clientX - from);
      width = Math.min(widestColumn, Math.max(narrowestColumn, next));
      show();
    };
    edge.addEventListener("pointermove", move);
    edge.addEventListener(
      "lostpointercapture",
      () => {
        edge.removeEventListener("pointermove", move);
        delete edge.dataset["held"];
        resize.ended(column, width === was ? null : width);
      },
      { once: true },
    );
  };
  return (
    <span
      aria-hidden
      onPointerDown={start}
      className="absolute inset-y-1 -right-1 z-1 w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:rounded-full hover:after:bg-border data-held:after:bg-strong touch:hidden"
    />
  );
}

const inPixels = (width: number) => ({
  width: `${width}px`,
  minWidth: `${width}px`,
  maxWidth: `${width}px`,
});
