// A new row's title, typed where the row will stand in a table or a list: at the end of the
// rows, or right under the row it is a sub-item of. Enter and leaving it make the row; Enter
// starts the next one under it, and Tab goes on to its first value, where typing goes on before
// the row is there. Esc makes none, and neither does a line without a title. New opens the
// row's page instead (new-rows.ts).

import { maxPageTitle, pageTitle, type Property } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { Plus } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { inView } from "./at-view.ts";
import type { TypedAhead } from "./values/from-value-to-value.ts";

export interface Naming {
  /** What titles are called in its Database. */
  label: string;
  title: string;
  /** The group it is made in. */
  column?: string | undefined;
  /** The row it is a sub-item of, right under which it gets its title. */
  parent?: string | undefined;
  /** It stands after all the others, and not right under one. */
  atEnd?: boolean | undefined;
  /** It is on its way to the server. */
  making: boolean;
  keep: (title: string, by: "enter" | "tab" | null) => void;
  /** `isLeft` when the person is at something else already. */
  cancel: (isLeft?: boolean) => void;
  /** Tells one line from the next. */
  line: number;
  /** What is typed in it by now. */
  typed: (title: string) => void;
  /** The ones over it, which the server is making. */
  over?: readonly Naming[];
  /** The last one that is there. */
  under?: string | undefined;
  /** Tab went on to its first value while it is made: what is typed there is kept until then. */
  onWith?: (typed: TypedAhead) => void;
}

/** The new row of a group, if it is typed in that. */
export const isNewIn = (naming: Naming | null, { id }: { id: string }): Naming | null =>
  naming?.column === id ? naming : null;

/** The rows of a View with the new ones where they are typed. */
export function withNew<Row extends { id: string }>(
  rows: readonly Row[],
  naming: Naming | null,
  drawRow: (row: Row) => ReactNode,
  drawNew: (naming: Naming) => ReactNode,
): ReactNode[] {
  const lines = naming ? [...(naming.over ?? []), naming] : [];
  // The first sub-item stands right under its row, the next ones under that.
  const above = naming?.under ?? naming?.parent;
  const at = naming?.atEnd ? rows.length : rows.findIndex(({ id }) => id === above) + 1;
  return rows
    .map(drawRow)
    .toSpliced(
      at,
      0,
      ...lines.map((each) => <Fragment key={`new ${each.line}`}>{drawNew(each)}</Fragment>),
    );
}

/** Marks a row's title, the way to its page. */
export const titleMark = (rowId: string) => ({ "data-row-title": rowId });
export const titleOf = (rowId: string) => inView(`[data-row-title="${rowId}"]`);

/** The same in one certain View. */
export const titleIn = (viewId: string, rowId: string) =>
  document.querySelector<HTMLElement>(`[data-view-frame="${viewId}"] [data-row-title="${rowId}"]`);

export function NewRowTitle({ naming }: { naming: Naming }) {
  if (!naming.making) return <TitleField naming={naming} />;
  return <span className="truncate px-2 font-medium text-strong">{pageTitle(naming)}</span>;
}

function TitleField({ naming }: { naming: Naming }) {
  // Enter keeps it, and so would the field as it goes.
  const over = useRef(false);
  /** A press beside it ends as a click: what is under it stays there until then. */
  const pressing = useRef(false);
  useEffect(() => {
    const gone = new AbortController();
    const on = { capture: true, signal: gone.signal };
    document.addEventListener("pointerdown", () => (pressing.current = true), on);
    for (const end of ["pointerup", "pointercancel"]) {
      document.addEventListener(end, () => (pressing.current = false), on);
    }
    return () => gone.abort();
  }, []);
  const end = (title: string, by: "enter" | "tab" | null) => {
    if (over.current) return;
    over.current = true;
    if (title.trim() !== "") return naming.keep(title.trim(), by);
    if (by !== null) return naming.cancel();
    if (!pressing.current) return naming.cancel(true);
    const leave = () => setTimeout(() => naming.cancel(true));
    const once = new AbortController();
    for (const ends of ["pointerup", "pointercancel"]) {
      document.addEventListener(ends, () => (once.abort(), leave()), { signal: once.signal });
    }
  };
  return (
    <Input
      variant="inPlace"
      autoFocus
      aria-label={naming.label}
      placeholder={t("common.untitled")}
      autoCapitalize="sentences"
      data-new-title=""
      enterKeyHint="next"
      maxLength={maxPageTitle}
      defaultValue={naming.title}
      onChange={(event) => naming.typed(event.target.value)}
      onBlur={(event) => end(event.target.value, null)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          over.current = true;
          naming.cancel();
        } else if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) {
          event.preventDefault();
          end(event.currentTarget.value, event.key === "Enter" ? "enter" : "tab");
        }
      }}
    />
  );
}

/** After the rows of a table or a list, or of a group: a row for each line that is typed there. */
export const AddRows = ({
  start,
  group,
  className,
}: {
  start: (from: HTMLElement) => void;
  /** The name of the group they are added to. */
  group?: string | undefined;
  className?: string;
}) => (
  <Button
    variant="ghost"
    size="sm"
    className={className}
    aria-label={group === undefined ? undefined : t("databases.view.addRowIn", { group })}
    onClick={(event) => start(event.currentTarget)}
  >
    <Plus />
    {t("databases.view.addRow")}
  </Button>
);

/**
 * The field of its first value until the row is there, when the value's own takes over.
 * Its name is the Property's alone: there is no row yet to name.
 */
export function FirstValue({
  property,
  onWith,
}: {
  property: Property;
  onWith: NonNullable<Naming["onWith"]>;
}) {
  const [ended, setEnded] = useState(false);
  return (
    <Input
      variant="inPlace"
      size={1}
      className="min-w-16"
      autoFocus
      readOnly={ended}
      aria-label={property.name}
      autoCapitalize="none"
      onChange={(event) => onWith({ words: event.target.value })}
      onKeyDown={(event) => {
        const { key, currentTarget, nativeEvent } = event;
        if (nativeEvent.isComposing || (key !== "Enter" && key !== "Tab")) return;
        event.preventDefault();
        if (!ended) onWith({ words: currentTarget.value, key });
        setEnded(true);
      }}
    />
  );
}
