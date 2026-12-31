// A Date: a day, typed as "5 Jan" or picked in a calendar, in a panel at its place. A time
// and an end are typed, "5 Jan 14:30 to 15:30", and stay when another day is picked.

import { firstDay, type Day } from "@loom/contract";
import { addDays, movedTo, readDate, readValue, valueInWords, valueToEdit } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Calendar, type CalendarHandle } from "@loom/ui/components/calendar";
import { Input } from "@loom/ui/components/input";
import { Panel } from "@loom/ui/components/panel";
import { touchSized } from "@loom/ui/lib/touch";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { goToValue } from "./from-value-to-value.ts";
import type { ValueProps } from "./row-value.tsx";
import { ValueButton } from "./value-button.tsx";

export function DateValue({
  property,
  value,
  today,
  label,
  spot,
  empty,
  keep,
  inSetup,
}: ValueProps) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  return (
    <>
      <ValueButton
        label={label}
        // "Tomorrow" would read as if a day that is set up moved on.
        words={valueInWords(property, value, inSetup ? {} : { today })}
        spot={spot}
        empty={empty}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        onClick={(event) => setAt(event.currentTarget)}
      />
      {at && (
        <DayPanel
          property={property}
          value={value === null ? null : String(value)}
          today={today}
          label={label}
          at={at}
          keep={keep}
          close={() => flushSync(() => setAt(null))}
          goOn={(by) => goToValue(spot, by)}
        />
      )}
    </>
  );
}

/** A quick note's due date is picked in it too (quick-note/quick-note-box.tsx). */
export function DayPanel({
  property,
  value,
  today,
  label,
  at,
  keep,
  close,
  goOn,
  onlyDays = false,
}: Pick<ValueProps, "property" | "today" | "label" | "keep"> & {
  value: string | null;
  at: HTMLElement;
  close: () => void;
  /** To the value beside it. Without one Tab stays in the panel. */
  goOn?: (by: 1 | -1) => void;
  /** It is about whole days, as with the day a Repeat begins on: no time and no end. */
  onlyDays?: boolean;
}) {
  // As it was then: the value may change while the panel is open.
  const [typedAtFirst] = useState(() => valueToEdit(property, value));
  const [words, setWords] = useState(typedAtFirst);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [shown, setShown] = useState(firstDay(value) ?? today);
  const calendar = useRef<CalendarHandle>(null);
  const why = useId();
  const pick = (day: Day | null) => {
    keep(day && value ? movedTo(value, day) : day);
    close();
  };
  /** Keeps what is typed, as a field that is left does; what can't be read holds the panel open. */
  const keepWords = (): boolean => {
    if (words === typedAtFirst) return true;
    const read = readValue(property, words, today);
    if ("trouble" in read) {
      setTrouble(read.trouble);
      return false;
    }
    if (onlyDays && read.value !== null && firstDay(read.value) !== read.value) {
      setTrouble(t("databases.trouble.notADay"));
      return false;
    }
    keep(read.value);
    return true;
  };
  return (
    <Panel
      open
      kind="value"
      anchor={at}
      title={property.name}
      label={label}
      onClose={(by) => {
        if (by === "esc" || keepWords()) close();
      }}
      {...(goOn && {
        onTab: (by) => {
          if (!keepWords()) return;
          close();
          goOn(by);
        },
      })}
    >
      <Input
        // A thumb picks from the calendar, which the keyboard would cover.
        autoFocus={!touchSized()}
        aria-label={label}
        aria-invalid={trouble !== null || undefined}
        aria-describedby={trouble === null ? undefined : why}
        placeholder={t("databases.cell.dayExample")}
        enterKeyHint="done"
        value={words}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setWords(event.target.value);
          setTrouble(null);
          const typed = firstDay(readDate(event.target.value, today));
          if (typed) setShown(typed);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            calendar.current?.enter();
          } else if (event.key === "Enter") {
            event.preventDefault();
            if (keepWords()) close();
          }
        }}
      />
      {trouble !== null && (
        <p id={why} role="alert" className="px-1 text-xs text-destructive">
          {trouble}
        </p>
      )}
      {/* All four in one line, for a thumb as well, or the calendar is pushed out of sight. */}
      <div className="-mx-1 flex touch:mx-0">
        {(
          [
            [t("databases.view.today"), today],
            [t("databases.cell.tomorrow"), addDays(today, 1)],
            [t("databases.cell.inAWeek"), addDays(today, 7)],
            [t("databases.cell.noDate"), null],
          ] as const
        ).map(([name, day]) => (
          <Button
            key={name}
            variant="choice"
            size="share"
            aria-pressed={firstDay(value) === day}
            onClick={() => pick(day)}
          >
            {name}
          </Button>
        ))}
      </div>
      <Calendar
        ref={calendar}
        value={firstDay(value)}
        today={today}
        at={shown}
        onAt={setShown}
        onPick={pick}
      />
    </Panel>
  );
}
