// A Date in the Quick note box: the button says it, and its panel changes it.

import type { Day, Property } from "@loom/contract";
import { dateInWords } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { flushSync } from "react-dom";
import { DayPanel } from "../databases/values/date-value.tsx";

export function DayButton({
  property,
  value,
  today,
  disabled,
  keep,
}: {
  property: Property;
  value: string | null;
  today: Day;
  disabled: boolean;
  keep: (value: string | null) => void;
}) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const says = value === null ? t("quickNote.noDate") : dateInWords(value, today);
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
          value={value}
          today={today}
          label={property.name}
          at={at}
          keep={(given) => keep(given as string | null)}
          close={() => flushSync(() => setAt(null))}
        />
      )}
    </>
  );
}
