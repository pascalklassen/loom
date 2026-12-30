// A Button where a row's values stand: a press sets what it is set up to set, all at once.
// Once the row holds all of that it has a check, and a press does nothing. It keeps the
// focus then, as nothing else says that the press was heard.

import { emptyButton } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import type { Page, Property, StoredValue } from "@loom/contract";
import { pageTitle } from "@loom/contract";
import { t } from "@loom/language";
import { pressButton, usePress } from "../pressing.ts";
import type { ValueProps } from "./row-value.tsx";

export function ButtonValue({ row, property, spot }: ValueProps) {
  return (
    <span data-value={spot} className="flex min-h-7.5 min-w-0 items-center px-1 touch:min-h-11">
      <PressedButton row={row} button={property} />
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
  const label = t("databases.cell.of", { property: button.name, row: pageTitle(row) });
  const name = <span className="truncate">{button.name}</span>;
  if (press?.is === "empty") {
    const why = emptyButton(button);
    return (
      // What is disabled hears no pointer, so what is around it says why. Words of its own say
      // it where nothing points, and on the row's page, where there is room.
      <span title={why} className="flex max-w-full min-w-0 flex-wrap items-center gap-x-2">
        <Button
          variant="outline"
          size="sm"
          disabled
          aria-label={t("databases.cell.says", { cell: label, value: why })}
          className="min-w-0"
        >
          {name}
        </Button>
        <span
          aria-hidden
          className="hidden text-xs text-muted-foreground in-[dd]:inline touch:inline"
        >
          {why}
        </span>
      </span>
    );
  }
  const isDone = press?.is === "done";
  return (
    <Button
      variant={isDone ? "done" : "outline"}
      size="sm"
      aria-label={
        isDone ? t("databases.cell.says", { cell: label, value: t("databases.cell.done") }) : label
      }
      aria-disabled={isDone || undefined}
      title={isDone ? t("databases.cell.holdsAll") : undefined}
      className="max-w-56 min-w-0 shrink"
      data-press={button.id}
      onClick={() => void pressButton(queryClient, row, button, onPressed)}
    >
      {isDone ? (
        <>
          <Check />
          {name}
        </>
      ) : (
        // As wide as it is with the check, half of that room on each side: a press moves nothing.
        <span className="truncate px-2.25 touch:px-2.5">{button.name}</span>
      )}
    </Button>
  );
}
