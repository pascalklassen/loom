// What a Formula gives for a row. It is only read: a press shows the line it comes from,
// with this row as its example. Where it can't be worked out, Excel's code stands there,
// and why on pointing and in what the press shows. While what it reads is still on its
// way there is "…", and never a number that would be wrong.

import { optionGiven, shownType, valueInWords } from "@loom/databases";
import { usePageNames } from "../../pages/linked.ts";
import { barBeside } from "../row-bars.tsx";
import { OptionTag } from "./option-tag.tsx";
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
  const titleOf = usePageNames();
  const option = failure ? undefined : optionGiven(property, value);
  return (
    <ValueButton
      label={label}
      words={
        failure
          ? // What waits, and one that is broken for every row, has a sentence alone.
            failure.waits
            ? failure.why
            : [failure.error, failure.why].filter(Boolean).join(". ")
          : valueInWords(property, value, { today, titleOf })
      }
      spot={spot}
      empty={empty}
      atEnd={shownType(property) === "number"}
      bar={failure ? null : barBeside(property, value)}
      aria-haspopup="dialog"
      onClick={(event) => setUp?.(event.currentTarget)}
    >
      {failure ? (
        <span className="min-w-0 wrap-anywhere text-muted-foreground in-[td]:truncate">
          {failure.error}
        </span>
      ) : (
        option && <OptionTag option={option} />
      )}
    </ValueButton>
  );
}
