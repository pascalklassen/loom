// A new row's title, typed where the row will stand. Enter and leaving it make the
// row, without a title too; Tab goes on to its first value, where typing goes on before
// the row is there; Esc makes none.

import { maxPageTitle, pageTitle, type Day, type Property } from "@loom/contract";
import { t } from "@loom/language";
import { Input } from "@loom/ui/components/input";
import { useRef, useState } from "react";
import { inView } from "./at-view.ts";
import type { TypedAhead } from "./values/from-value-to-value.ts";

export interface Naming {
  /** What titles are called in its Database. */
  label: string;
  title: string;
  /** On a board the column, else the group, it is made in. */
  column?: string | undefined;
  /** The row it is a sub-item of, right under which it gets its title. */
  under?: string | undefined;
  /** On a calendar: the day it is made on, or null where a Formula gives its day. */
  day?: Day | null | undefined;
  /** It is on its way to the server. */
  making: boolean;
  keep: (title: string, by: "enter" | "tab" | null) => void;
  cancel: () => void;
  /** Tab went on to its first value while it is made: what is typed there is kept until then. */
  onWith?: (typed: TypedAhead) => void;
}

/** The new row of a column or a group: New in it has it start there. */
export const isNewIn = (naming: Naming | null, { id }: { id: string }): Naming | null =>
  naming?.column === id ? naming : null;

/** The new row that gets its title over all others, or as the first sub-item of this one. */
export const isNewAt = (naming: Naming | null, under?: string): Naming | null =>
  naming?.under === under ? naming : null;

/** Marks a row's title, the way to its page. */
export const titleMark = (rowId: string) => ({ "data-row-title": rowId });
export const titleOf = (rowId: string) => inView(`[data-row-title="${rowId}"]`);

/** The same in one certain View. */
export const titleIn = (viewId: string, rowId: string) =>
  document.querySelector<HTMLElement>(`[data-view-frame="${viewId}"] [data-row-title="${rowId}"]`);

export function NewRowTitle({ naming }: { naming: Naming }) {
  // Enter keeps it, and so would the field as it goes.
  const over = useRef(false);
  if (naming.making) {
    return <span className="truncate px-2 font-medium text-strong">{pageTitle(naming)}</span>;
  }
  const end = (title: string, by: "enter" | "tab" | null) => {
    if (over.current) return;
    over.current = true;
    naming.keep(title.trim(), by);
  };
  return (
    <Input
      variant="inPlace"
      autoFocus
      aria-label={naming.label}
      placeholder={t("common.untitled")}
      autoCapitalize="sentences"
      enterKeyHint="done"
      maxLength={maxPageTitle}
      defaultValue={naming.title}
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
