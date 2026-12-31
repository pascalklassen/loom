// The lines under a Date's calendar: its time, when it ends, and the reminder of its own. Each comes by a press and
// goes with its X, and what is changed in one counts at once.

import { spanOf, type Day, type OwnReminder } from "@loom/contract";
import {
  anHourLong,
  clockInWords,
  dayInWords,
  endingAt,
  readClock,
  remindedOf,
  startingAt,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { touchSized } from "@loom/ui/lib/touch";
import { Plus } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Drop } from "../panel-lines.tsx";
import { Picker } from "../picker.tsx";
import { daysChoice, idOfWhen, minutesChoice, whenFrom } from "../reminder-choices.ts";
import { WhereItSays } from "../reminder-setup.tsx";
import { TypedField } from "../typed-field.tsx";

export function DateParts({
  value,
  today,
  change,
  picksEnd,
  pickEnd,
}: {
  value: string | null;
  today: Day;
  /** Changes what is there by now, which for a Date without a day is today. */
  change: (how: (value: string) => string) => void;
  /** Whether the calendar is for the last day now, and has it so. */
  picksEnd: boolean;
  pickEnd: (picks: boolean) => void;
}) {
  const [asksTime, setAsksTime] = useState(false);
  const span = spanOf(value);
  const { at, to, until, remind } = span ?? {};
  const hasTime = at !== undefined || asksTime;
  const hasEnd = until !== undefined || (span !== null && to !== span.from);
  const lastDay = hasEnd ? dayInWords(to!, today) : t("databases.cell.pickLastDay");
  return (
    <div className="flex flex-col gap-1.5 border-t pt-2">
      {hasTime && (
        <Part
          name={t("databases.cell.time")}
          dropLabel={t("databases.cell.removeTime")}
          drop={() => {
            setAsksTime(false);
            if (at !== undefined) change((now) => startingAt(now, null));
          }}
        >
          <ClockField
            key={at}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- it was just asked for
            autoFocus={asksTime}
            label={t("databases.cell.time")}
            value={at ?? ""}
            keep={(time) => {
              setAsksTime(false);
              if (time !== (at ?? "")) change((now) => startingAt(now, time || null));
            }}
          />
        </Part>
      )}
      {(hasEnd || picksEnd) && (
        <Part
          name={t("databases.cell.end")}
          dropLabel={t("databases.cell.removeEnd")}
          drop={() => {
            pickEnd(false);
            if (hasEnd) change((now) => endingAt(now, null));
          }}
        >
          <Button
            variant="choice"
            size="sm"
            aria-label={`${t("databases.cell.lastDay")}: ${lastDay}`}
            aria-pressed={picksEnd}
            onClick={() => pickEnd(!picksEnd)}
          >
            {lastDay}
          </Button>
          {until !== undefined && (
            <ClockField
              key={until}
              label={t("databases.cell.endTime")}
              value={until}
              keep={(time) => {
                if (time !== until) change((now) => endingAt(now, time || null));
              }}
            />
          )}
        </Part>
      )}
      {remind && (
        <OwnReminderLine
          remind={remind}
          hasTime={at !== undefined}
          keep={(next) => change((now) => remindedOf(now, next))}
        />
      )}
      {(!hasTime || (!hasEnd && !picksEnd) || !remind) && (
        <div className="-ml-1.5 flex flex-wrap touch:-ml-2.5">
          {!hasTime && (
            <Button
              variant="ghost"
              size="sm"
              data-add=""
              aria-label={t("databases.cell.addTime")}
              onClick={() => setAsksTime(true)}
            >
              <Plus />
              {t("databases.cell.time")}
            </Button>
          )}
          {!hasEnd && !picksEnd && (
            <Button
              variant="ghost"
              size="sm"
              data-add=""
              aria-label={t("databases.cell.addEnd")}
              onClick={() => (at === undefined ? pickEnd(true) : change(anHourLong))}
            >
              <Plus />
              {t("databases.cell.end")}
            </Button>
          )}
          {!remind && (
            <Button
              variant="ghost"
              size="sm"
              data-add=""
              onClick={() =>
                change((now) => remindedOf(now, spanOf(now)?.at === undefined ? onTheDay : soon))
              }
            >
              <Plus />
              {t("databases.setup.remind.me")}
            </Button>
          )}
        </div>
      )}
      {remind && <WhereItSays />}
    </div>
  );
}

/** What a reminder begins as, on a whole day and before a time. */
const onTheDay: OwnReminder = { before: 0, at: "09:00" };
const soon: OwnReminder = { minutes: 30 };

function OwnReminderLine({
  remind,
  hasTime,
  keep,
}: {
  remind: OwnReminder;
  hasTime: boolean;
  keep: (next: OwnReminder | null) => void;
}) {
  return (
    <Part
      name={t("databases.cell.reminder")}
      dropLabel={t("databases.cell.removeReminder")}
      drop={() => keep(null)}
    >
      <Picker
        label={t("databases.cell.reminder")}
        now={idOfWhen(remind)}
        choices={[...(hasTime ? minutesChoice(remind) : []), ...daysChoice(remind)]}
        onPick={(id) => keep(whenFrom(id, remind))}
      />
      {"at" in remind && (
        <ClockField
          key={remind.at}
          label={t("databases.cell.reminderTime")}
          value={remind.at}
          keep={(time) => {
            if (time && time !== remind.at) keep({ ...remind, at: time });
          }}
        />
      )}
    </Part>
  );
}

const Part = ({
  name,
  dropLabel,
  drop,
  children,
}: {
  name: string;
  dropLabel: string;
  drop: () => void;
  children: ReactNode;
}) => (
  <div role="group" aria-label={name} className="flex flex-wrap items-center gap-1.5">
    <span className="flex-1 px-1 font-medium text-strong">{name}</span>
    {children}
    <Drop label={dropLabel} drop={drop} />
  </div>
);

/**
 * A time as the person has it written; "" for none. A phone has a wheel of its own for it.
 * What can't be read stays, with the reason under it.
 */
function ClockField({
  label,
  value,
  keep,
  autoFocus = false,
}: {
  label: string;
  value: string;
  keep: (time: string) => void;
  autoFocus?: boolean;
}) {
  const [isWrong, setIsWrong] = useState(false);
  const why = useId();
  const shared = { label, autoFocus, variant: "time" } as const;
  if (touchSized()) {
    return (
      <TypedField {...shared} type="time" value={value} keep={(time) => keep(time.slice(0, 5))} />
    );
  }
  return (
    <>
      <TypedField
        {...shared}
        className="w-20"
        value={value && clockInWords(value)}
        keep={(words) => {
          const time = words.trim() === "" ? "" : readClock(words);
          setIsWrong(time === null);
          if (time !== null) keep(time);
        }}
        {...(isWrong && { "aria-invalid": true, "aria-describedby": why })}
      />
      {isWrong && (
        <p id={why} role="alert" className="order-last basis-full px-1 text-xs text-destructive">
          {t("databases.cell.notATime", { example: clockInWords("14:30") })}
        </p>
      )}
    </>
  );
}
