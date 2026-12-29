// What a Formula gives for a row. It is only read: a press shows the line it comes from,
// with this row as its example. Where it can't be worked out, Excel's code stands there,
// and why on pointing and in what the press shows.

import { shownType, valueInWords } from "@loom/databases";
import { useLinkNames } from "../../pages/linked-pages.ts";
import type { ValueProps } from "./row-value.tsx";
import { ValueButton } from "./value-button.tsx";

export function FormulaValue({
  property,
  value,
  failure,
  today,
  label,
  spot,
  empty,
  setUp,
}: ValueProps) {
  const titleOf = useLinkNames();
  return (
    <ValueButton
      label={label}
      words={
        failure
          ? // One that is broken for every row has a sentence alone.
            failure.why
            ? `${failure.error}. ${failure.why}`
            : failure.error
          : valueInWords(property, value, { today, titleOf })
      }
      spot={spot}
      empty={empty}
      atEnd={shownType(property) === "number"}
      aria-haspopup="dialog"
      onClick={(event) => setUp(event.currentTarget)}
    >
      {failure && (
        <span className="min-w-0 wrap-anywhere text-muted-foreground in-[td]:truncate">
          {failure.error}
        </span>
      )}
    </ValueButton>
  );
}
