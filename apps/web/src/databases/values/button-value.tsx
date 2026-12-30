// A Button where a row's values stand: a press sets what it is set up to set, all at once.
// Once the row holds all of that it has a check, and a press does nothing. It keeps the
// focus then, as nothing else says that the press was heard.

import { emptyButton } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import type { Page, Property, StoredValue } from "@loom/contract";
import { pageTitle } from "@loom/contract";
import { pressButton, usePress } from "../pressing.ts";
import type { ValueProps } from "./row-value.tsx";

export function ButtonValue({ row, property, spot, empty }: ValueProps) {
  const isUnset = usePress(row, property)?.is === "empty";
  return (
    <span
      data-value={spot}
      className="flex min-h-7.5 min-w-0 flex-wrap items-center gap-x-2 px-1 touch:min-h-11"
    >
      <PressedButton row={row} button={property} />
      {/* In a table the button says it on pointing: there is no room for it on each row. */}
      {isUnset && empty !== undefined && (
        <span aria-hidden className="text-xs text-muted-foreground">
          {emptyButton(property)}
        </span>
      )}
    </span>
  );
}

/** The button itself, wherever a row shows. */
export function PressedButton({
  row,
  button,
  onPressed,
}: {
  row: Page;
  button: Property;
  /** What a press gives the row, as soon as it is pressed. */
  onPressed?: ((values: Record<string, StoredValue | null>) => void) | undefined;
}) {
  const queryClient = useQueryClient();
  const press = usePress(row, button);
  const label = `${button.name} of ${pageTitle(row)}`;
  const name = <span className="truncate">{button.name}</span>;
  if (press?.is === "empty") {
    const why = emptyButton(button);
    return (
      // What is disabled hears no pointer, so what is around it says why.
      <span title={why} className="flex max-w-full min-w-0">
        <Button
          variant="outline"
          size="sm"
          disabled
          aria-label={`${label}: ${why}`}
          className="min-w-0"
        >
          {name}
        </Button>
      </span>
    );
  }
  const isDone = press?.is === "done";
  return (
    <Button
      variant={isDone ? "done" : "outline"}
      size="sm"
      aria-label={isDone ? `${label}: done` : label}
      aria-disabled={isDone || undefined}
      title={isDone ? "The row holds all that it sets" : undefined}
      className="max-w-56 min-w-0 shrink"
      onClick={() => void pressButton(queryClient, row, button, onPressed)}
    >
      {isDone && <Check />}
      {name}
    </Button>
  );
}
