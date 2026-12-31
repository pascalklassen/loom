// The day a condition compares a Date with: a button that says it, and the panel in which
// a row's day is typed or picked.

import type { Day, Property } from "@loom/contract";
import { dayInWords } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useState } from "react";
import { flushSync } from "react-dom";
import { DayPanel } from "./values/date-value.tsx";

export function DayAsked({
  property,
  value,
  today,
  keep,
}: {
  property: Property;
  value: Day;
  today: Day;
  keep: (day: Day) => void;
}) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const label = t("databases.lines.day", { property: property.name });
  // "Tomorrow" would read as if it moved on.
  const words = dayInWords(value);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-label={`${label}: ${words}`}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        onClick={(event) => setAt(event.currentTarget)}
      >
        {words}
      </Button>
      {at && (
        <DayPanel
          // A Formula that gives a day is asked as a Date is.
          property={{ ...property, type: "date" }}
          value={value}
          today={today}
          label={label}
          at={at}
          always
          onlyDays
          // Without a day there is nothing to compare with: the one it had counts still.
          keep={(day) => typeof day === "string" && keep(day)}
          close={() => flushSync(() => setAt(null))}
        />
      )}
    </>
  );
}
