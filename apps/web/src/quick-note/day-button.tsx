// A day in the Quick note box: the button says it, and its panel changes it.

import type { Day, Property } from "@loom/contract";
import { dayInWords } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { flushSync } from "react-dom";
import { DayPanel } from "../databases/values/date-value.tsx";

export function DayButton({
  property,
  day,
  today,
  disabled,
  keep,
}: {
  property: Property;
  day: Day | null;
  today: Day;
  disabled: boolean;
  keep: (day: Day | null) => void;
}) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const says = day === null ? t("quickNote.noDate") : dayInWords(day, today);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-label={`${property.name}: ${says}`}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        onClick={(event) => setAt(event.currentTarget)}
      >
        {says}
        <ChevronDown />
      </Button>
      {at && (
        <DayPanel
          property={property}
          value={day}
          today={today}
          label={property.name}
          at={at}
          keep={(value) => keep(value as Day | null)}
          close={() => flushSync(() => setAt(null))}
        />
      )}
    </>
  );
}
