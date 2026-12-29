// A value where it is only read: what its button says elsewhere, and no way to change it.

import type { Day, Property, StoredValue } from "@loom/contract";
import { heldValue, listIn, optionOf, valueInWords } from "@loom/databases";
import { cn } from "@loom/ui/lib/class-names";
import { useLinkNames } from "../../pages/linked-pages.ts";
import { OptionTag } from "./option-tag.tsx";

export function WordsOfValue({
  property,
  value,
  today,
}: {
  property: Property;
  value: StoredValue | null;
  today: Day;
}) {
  const titleOf = useLinkNames();
  const isPicked = property.options !== undefined;
  const words = valueInWords(property, value, { today, titleOf });
  return (
    <span
      title={words || undefined}
      className={cn(
        "flex min-h-7.5 min-w-10 items-center gap-1.5 px-2",
        property.type === "number" && "in-[td]:justify-end tabular-nums",
      )}
    >
      {isPicked ? (
        listIn(heldValue(property, value) ?? value).flatMap((id) => {
          const option = optionOf(property, id);
          return option ? [<OptionTag key={id} option={option} />] : [];
        })
      ) : (
        <span className="truncate in-[td:not([data-set])]:max-w-56">{words}</span>
      )}
    </span>
  );
}
