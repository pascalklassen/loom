// A Date: a day, typed as "5 Jan" or picked in a calendar, in a panel at its place. A time
// and an end are typed too, "5 Jan 14:30 to 15:30", or given in the lines under the calendar,
// and stay when another day is picked.

import { firstDay, lastDay, spanOf, type Day } from "@loom/contract";
import {
  addDays,
  keepingReminder,
  movedTo,
  reachingTo,
  readDate,
  readValue,
  remindersInWords,
  valueInWords,
  valueToEdit,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Calendar, type CalendarHandle } from "@loom/ui/components/calendar";
import { Input } from "@loom/ui/components/input";
import { Panel } from "@loom/ui/components/panel";
import { touchSized } from "@loom/ui/lib/touch";
import { Bell } from "lucide-react";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DateParts } from "./date-parts.tsx";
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
  const own = spanOf(value)?.remind;
  return (
    <>
      <ValueButton
        label={label}
        // "Tomorrow" would read as if a day that is set up moved on.
        words={valueInWords(property, value, inSetup ? {} : { today })}
        spot={spot}
        empty={empty}
        mark={
          own && {
            sign: <Bell aria-hidden className="size-3" />,
            says: t("databases.cell.reminds", { when: remindersInWords([own]) }),
          }
        }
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
  always = false,
}: Pick<ValueProps, "property" | "today" | "label" | "keep"> & {
  value: string | null;
  at: HTMLElement;
  close: () => void;
  /** To the value beside it. Without one Tab stays in the panel. */
  goOn?: (by: 1 | -1) => void;
  /** It is about whole days, as with the day a Repeat begins on: no time and no end. */
  onlyDays?: boolean;
  /** There is always one, so "No date" isn't offered. */
  always?: boolean;
}) {
  // As it was then: the value may change while the panel is open.
  const [typedAtFirst, setTypedAtFirst] = useState(() => valueToEdit(property, value));
  const [words, setWords] = useState(typedAtFirst);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [shown, setShown] = useState(firstDay(value) ?? today);
  const [picksEnd, setPicksEnd] = useState(false);
  /** What is typed was kept with a change of one of the lines, which may come as it closes. */
  const isKept = useRef(false);
  const calendar = useRef<CalendarHandle>(null);
  const field = useRef<HTMLInputElement>(null);
  const why = useId();
  /** What it says by now, typed or not; undefined for what can't be read, which it says then. */
  const said = (): string | null | undefined => {
    if (words === typedAtFirst) return value;
    const read = readValue(property, words, today);
    if ("trouble" in read) {
      setTrouble(read.trouble);
      return undefined;
    }
    const given = read.value === null ? null : String(read.value);
    if (onlyDays && firstDay(given) !== given) {
      setTrouble(t("databases.trouble.notADay"));
      return undefined;
    }
    // Its reminder isn't among the words, so they don't say that it goes.
    return given && keepingReminder(given, value);
  };
  /** Keeps what is typed, as a field that is left does; what can't be read holds the panel open. */
  const keepWords = (): boolean => {
    if (isKept.current) return true;
    const given = said();
    if (given === undefined) return false;
    if (words !== typedAtFirst) keep(given);
    return true;
  };
  /** Keeps one part of it that was changed, and stays open for the others. */
  const change = (how: (value: string) => string) => {
    const given = said();
    if (given === undefined) return;
    const next = how(given ?? today);
    keep(next);
    isKept.current = true;
    const written = valueToEdit(property, next);
    setTypedAtFirst(written);
    setWords(written);
    setShown(firstDay(next)!);
  };
  const pick = (day: Day | null) => {
    if (day !== null && picksEnd) change((now) => reachingTo(now, day));
    else keep(day && value ? movedTo(value, day) : day);
    close();
  };
  return (
    <Panel
      open
      kind="value"
      anchor={at}
      title={property.name}
      label={label}
      field={touchSized() ? undefined : field}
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
        ref={field}
        // A thumb picks from the calendar, which the keyboard would cover.
        autoFocus={!touchSized()}
        aria-label={label}
        aria-invalid={trouble !== null || undefined}
        aria-describedby={trouble === null ? undefined : why}
        placeholder={t(onlyDays ? "databases.cell.dayExample" : "databases.cell.dateExample")}
        enterKeyHint="done"
        value={words}
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setWords(event.target.value);
          isKept.current = false;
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
            ...(always ? [] : [[t("databases.cell.noDate"), null] as const]),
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
      <div data-tabs-within className="contents">
        <Calendar
          ref={calendar}
          value={firstDay(value)}
          until={lastDay(value)}
          today={today}
          at={shown}
          onAt={setShown}
          onPick={pick}
        />
        {!onlyDays && (
          <DateParts
            value={value}
            today={today}
            change={change}
            picksEnd={picksEnd}
            pickEnd={(picks) => {
              setPicksEnd(picks);
              setShown((picks ? lastDay(value) : firstDay(value)) ?? today);
            }}
          />
        )}
      </div>
    </Panel>
  );
}
