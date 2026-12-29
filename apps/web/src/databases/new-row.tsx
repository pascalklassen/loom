// A new row's title, typed where the row will stand. Enter and leaving it make the
// row, without a title too; Tab goes on to its first value, where typing goes on before
// the row is there; Esc makes none.

import { maxPageTitle, pageTitle } from "@loom/contract";
import { Input } from "@loom/ui/components/input";
import { useRef } from "react";

export interface Naming {
  title: string;
  /** It is on its way to the server. */
  making: boolean;
  keep: (title: string, by: "enter" | "tab" | null) => void;
  cancel: () => void;
  /** Tab went on to its first value while it is made: what is typed there is kept until then. */
  onWith?: (words: string) => void;
}

/** Marks a row's title, the way to its page. */
export const titleMark = (rowId: string) => ({ "data-row-title": rowId });
export const titleOf = (rowId: string) =>
  document.querySelector<HTMLElement>(`[data-row-title="${rowId}"]`);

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
      aria-label="Title"
      placeholder="Untitled"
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

/** The field of its first value until the row is there, when the value's own takes over. */
export function FirstValue({ label, onWith }: { label: string; onWith: (words: string) => void }) {
  return (
    <Input
      variant="inPlace"
      size={1}
      className="min-w-16"
      autoFocus
      aria-label={label}
      autoCapitalize="none"
      onChange={(event) => onWith(event.target.value)}
      onKeyDown={(event) => {
        // There is nothing to keep it in yet, nor to go on to.
        if (event.key === "Tab" || event.key === "Enter") event.preventDefault();
      }}
    />
  );
}
