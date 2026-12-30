// The Buttons of a row where its values are words: on a board's card and in a list, and
// wherever else a row is drawn whole. They stand over the way to its page, which fills it.

import type { Page, Property, StoredValue } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { use } from "react";
import { OnlyToRead } from "./only-to-read.ts";
import { PressedButton } from "./values/button-value.tsx";

/** Nothing where the View shows no Button, or is only read. */
export function RowButtons({
  row,
  properties,
  onPressed,
  className,
}: {
  row: Page;
  /** Those the View shows; the Buttons among them show here. */
  properties: readonly Property[];
  /** What a press gives the row, as soon as it is pressed. */
  onPressed?: (values: Record<string, StoredValue | null>) => void;
  className?: string;
}) {
  const buttons = properties.filter(({ type }) => type === "button");
  if (use(OnlyToRead) || buttons.length === 0) return null;
  return (
    <span className={cn("relative z-10 flex min-w-0 flex-wrap items-center gap-1.5", className)}>
      {buttons.map((button) => (
        <PressedButton key={button.id} row={row} button={button} onPressed={onPressed} />
      ))}
    </span>
  );
}
