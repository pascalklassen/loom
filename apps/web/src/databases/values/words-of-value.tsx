// A value where it is only read: what its button says elsewhere, and no way to change it.
// Where a Formula can't be worked out, Excel's code stands there too, with why on pointing.

import type { Day, Property, StoredValue } from "@loom/contract";
import {
  filesHeld,
  heldValue,
  optionGiven,
  optionOf,
  shownType,
  valueInWords,
  type Failure,
} from "@loom/databases";
import { cn } from "@loom/ui/lib/class-names";
import { usePageNames } from "../../pages/linked.ts";
import { Bar, barBeside } from "../row-bars.tsx";
import { useSaidFrom } from "../shown-rows.ts";
import { HeldFiles } from "./held-files.tsx";
import { OptionTag } from "./option-tag.tsx";
import { wideAsOneLine, wrapping } from "./wrapping.ts";

export function WordsOfValue({
  property,
  value,
  failure,
  today,
}: {
  property: Property;
  value: StoredValue | null;
  failure?: Failure | undefined;
  today: Day;
}) {
  const titleOf = usePageNames();
  const from = useSaidFrom(today);
  const given = failure ? undefined : optionGiven(property, value);
  const isPicked = property.options !== undefined || given !== undefined;
  // One of a Choice or a Status, a list of Tags, or the one that a Formula names.
  const picked = given
    ? [given]
    : [heldValue(property, value)].flat().flatMap((id) => optionOf(property, id) ?? []);
  const bar = failure ? null : barBeside(property, value);
  const shown = shownType(property);
  const words = failure?.error ?? valueInWords(property, value, { today: from, titleOf });
  return (
    <span
      title={(failure?.why ?? words) || undefined}
      className={cn(
        "flex min-h-7.5 min-w-10 items-center gap-1.5 px-2 in-data-wraps:flex-wrap in-data-wraps:py-1.25",
        shown === "number" && "in-[td]:justify-end tabular-nums",
      )}
    >
      {isPicked ? (
        picked.map((option) => <OptionTag key={option.id} option={option} />)
      ) : shown === "files" ? (
        <HeldFiles files={filesHeld(value)} named />
      ) : (
        <>
          {bar && <Bar full={bar.full} className="w-20 in-[td]:grow" />}
          <span
            style={bar?.number}
            // On paper, where long words break, a day and a number don't.
            data-unbroken={shown === "date" || shown === "number" || undefined}
            className={cn(
              "truncate in-[td:not([data-set])]:max-w-56",
              wrapping,
              wideAsOneLine,
              failure && "text-muted-foreground",
              bar && "shrink-0 in-[td]:text-right",
            )}
          >
            {words}
          </span>
        </>
      )}
    </span>
  );
}
