// When a Template makes a row by itself: how often, from when until when, into which Date
// and how long before its day. Nothing counts before it is
// confirmed, as each change makes rows and takes others away. It shows the next three days.

import {
  databaseOf,
  isTemplate,
  longestAhead,
  pageTitle,
  type DatabaseSetup,
  type Day,
  type Page,
  type Property,
  type Repeat,
} from "@loom/contract";
import {
  aheads,
  dayInWords,
  longDay,
  newRepeat,
  nextDays,
  plannedDays,
  propertiesOf,
  repeatOf,
  repeatTrouble,
  addDays,
  tidyRepeat,
  weekdayNames,
} from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useDailyNotes } from "../daily-notes/daily-notes-query.ts";
import { useDatabaseNow, useToday } from "../databases/database-query.ts";
import { Picker } from "../databases/picker.tsx";
import { DayPanel } from "../databases/values/date-value.tsx";
import { usePages } from "../pages/pages-query.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { repeatRow, setRepeat } from "./repeat-changes.ts";
import { closeRepeat, useRepeating } from "./repeat-store.ts";

/** The one the shell shows. */
export function RepeatPanel() {
  const { pageId, at } = useRepeating();
  const pages = usePages() ?? [];
  const page = pages.find(({ id }) => id === pageId);
  const database = page && databaseOf(pages, page);
  if (!page || !database || !at) return null;
  return <OpenRepeat key={page.id} page={page} database={database} at={at} />;
}

function OpenRepeat({ page, database, at }: { page: Page; database: Page; at: HTMLElement }) {
  const known = useDatabaseNow(database.id);
  const today = useToday();
  const daily = useDailyNotes();
  if (!known || !today) return null;
  const withheld =
    daily?.databaseId === database.id
      ? "Rows here can't repeat. This Database keeps the daily notes, and “Today” makes the one for each day."
      : database.template !== undefined
        ? "Rows here can't repeat, as this Database is in a Template itself. They can in what is made from it."
        : null;
  return (
    <Panel
      open
      anchor={at}
      title={`Repeat ${pageTitle(page)}`}
      label="Repeat"
      onClose={() => flushSync(closeRepeat)}
    >
      {withheld === null ? (
        <RepeatForm page={page} databaseId={database.id} setup={known.setup} today={today} />
      ) : (
        <p className="px-1 text-muted-foreground">{withheld}</p>
      )}
    </Panel>
  );
}

const isWhole = (number: number, most: number) =>
  Number.isInteger(number) && number >= 1 && number <= most;
const units = { day: "day", week: "week", month: "month", year: "year" } as const;

/** What a row's repeat starts with: from its own day on, into the Date that says that. */
function startsAs(setup: DatabaseSetup, today: Day, held: unknown): Repeat {
  return newRepeat(setup, typeof held === "string" ? held : today);
}

function RepeatForm({
  page,
  databaseId,
  setup,
  today,
}: {
  page: Page;
  databaseId: string;
  setup: DatabaseSetup;
  today: Day;
}) {
  const queryClient = useQueryClient();
  const rows = useDatabaseNow(databaseId)?.rows;
  const isRow = !isTemplate(page);
  const [now] = useState(() => (isRow ? null : repeatOf(setup, page.id)));
  const [draft, setDraft] = useState<Repeat>(() => {
    if (now) return now;
    const { date } = newRepeat(setup, today);
    const held = rows?.find((row) => row.page === page.id)?.values[date ?? ""];
    // Which day of the month it is follows its first day until it is picked.
    const { monthday: _its, ...rest } = startsAs(setup, today, isRow ? held : null);
    return rest;
  });
  // As typed, which may be no number for a moment.
  const [every, setEvery] = useState(String(draft.every));
  const [monthday, setMonthday] = useState<string | null>(
    draft.monthday === undefined ? null : String(draft.monthday),
  );
  const [isSending, setIsSending] = useState(false);
  const isSlow = useAfter(isSending, spinnerAfterMs);
  const why = useId();
  const give = (part: Partial<Repeat>) => setDraft((was) => ({ ...was, ...part }));

  const numbers = {
    every: Number(every),
    ...(draft.unit === "month" && monthday !== null ? { monthday: Number(monthday) } : {}),
  };
  const typedWrong = !isWhole(numbers.every, 999)
    ? "Every how many? A number from 1 to 999."
    : numbers.monthday !== undefined && !isWhole(numbers.monthday, 31)
      ? "A month has the days from 1 to 31."
      : null;
  const repeat = typedWrong === null ? tidyRepeat({ ...draft, ...numbers }) : null;
  const trouble = typedWrong ?? (repeat && repeatTrouble(setup, repeat));
  const next = repeat && trouble === null ? nextDays(repeat, today, 3) : [];
  const atOnce =
    repeat && trouble === null
      ? plannedDays(repeat, today, addDays(today, repeat.ahead)).length
      : 0;

  const dates = propertiesOf(setup).filter(({ type }) => type === "date");
  const ahead = aheads.some(({ days }) => days === draft.ahead)
    ? aheads
    : [...aheads, { days: draft.ahead, name: `${draft.ahead} days before` }].toSorted(
        (a, b) => a.days - b.days,
      );
  const send = () => {
    if (!repeat || trouble !== null || isSending) return;
    if (!isRow) {
      flushSync(closeRepeat);
      void setRepeat(queryClient, databaseId, page, repeat);
      return;
    }
    setIsSending(true);
    void repeatRow(queryClient, page, repeat).then((done) => {
      setIsSending(false);
      if (done) flushSync(closeRepeat);
    });
  };
  const on = tidyRepeat({ ...draft, unit: "week" }).weekdays!;
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <Asked name="Every">
        <Input
          aria-label="Every how many"
          inputMode="numeric"
          className="w-14"
          value={every}
          aria-invalid={!isWhole(numbers.every, 999) || undefined}
          aria-describedby={why}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setEvery(event.target.value)}
        />
        <Picker
          label="Repeats by"
          size="default"
          now={draft.unit}
          choices={Object.values(units).map((id) => ({ id, name: every === "1" ? id : `${id}s` }))}
          onPick={(unit) => give({ unit })}
        />
      </Asked>
      {draft.unit === "week" && (
        <div
          role="group"
          aria-label="On which weekdays"
          className="flex px-1 touch:-mx-1 touch:px-0"
        >
          {weekdayNames.map((name, index) => {
            const isOn = on.includes(index + 1);
            return (
              <Button
                key={name}
                type="button"
                variant="choice"
                size="share"
                aria-pressed={isOn}
                className="flex-1"
                onClick={() => {
                  const left = isOn
                    ? on.filter((each) => each !== index + 1)
                    : [...on, index + 1].toSorted((a, b) => a - b);
                  // One at least.
                  if (left.length > 0) give({ weekdays: left });
                }}
              >
                <span aria-hidden>{name.slice(0, 2)}</span>
                <span className="sr-only">{name}</span>
              </Button>
            );
          })}
        </div>
      )}
      {draft.unit === "month" && (
        <Asked name="On day">
          <Input
            aria-label="On which day of the month"
            inputMode="numeric"
            className="w-14"
            value={monthday ?? String(Number(draft.from.slice(8)))}
            aria-invalid={
              (numbers.monthday !== undefined && !isWhole(numbers.monthday, 31)) || undefined
            }
            aria-describedby={why}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setMonthday(event.target.value)}
          />
          {(repeat?.monthday ?? 0) > 28 && (
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">
              or the last of a shorter month
            </span>
          )}
        </Asked>
      )}
      <Asked name="From">
        <DayButton
          label="From which day"
          day={draft.from}
          today={today}
          none="Today"
          keep={(from) => give({ from: from ?? today })}
        />
      </Asked>
      <Asked name="Until">
        <DayButton
          label="Until which day"
          day={draft.until ?? null}
          today={today}
          none="For good"
          keep={(until) =>
            setDraft(({ until: _was, ...rest }) => (until ? { ...rest, until } : rest))
          }
        />
      </Asked>
      {dates.length > 0 && (
        <Asked name="Day goes in">
          <Picker<string | null>
            label="Which Date gets the day"
            size="default"
            now={dates.some(({ id }) => id === draft.date) ? draft.date! : null}
            choices={[
              ...dates.map(({ id, name }) => ({ id, name })),
              { id: null, name: "No Date" },
            ]}
            onPick={(date) =>
              setDraft(({ date: _was, ...rest }) => (date === null ? rest : { ...rest, date }))
            }
          />
        </Asked>
      )}
      <Asked name="Made">
        <Picker
          label="How long before its day a row is there"
          size="default"
          now={String(draft.ahead)}
          choices={ahead.map(({ days, name }) => ({ id: String(days), name }))}
          onPick={(days) => give({ ahead: Math.min(Number(days), longestAhead) })}
        />
      </Asked>
      <p
        id={why}
        role={trouble === null ? undefined : "alert"}
        className={
          trouble === null
            ? "border-t px-1 pt-2.5 text-muted-foreground"
            : "border-t px-1 pt-2.5 text-destructive"
        }
      >
        {trouble ?? <NextDays days={next} today={today} atOnce={atOnce} />}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {now && (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto -ml-1.75"
            onClick={() => {
              flushSync(closeRepeat);
              void setRepeat(queryClient, databaseId, page, null);
            }}
          >
            Stop repeating
          </Button>
        )}
        <Button type="submit" disabled={trouble !== null || isSending}>
          <span className="grid place-items-center">
            <span className={cn("col-start-1 row-start-1", isSlow && "opacity-0")}>
              {now ? "Save" : "Repeat"}
            </span>
            {isSlow && (
              <LoaderCircle aria-hidden className="col-start-1 row-start-1 animate-spin" />
            )}
          </span>
        </Button>
      </div>
    </form>
  );
}

/** One thing it asks, in a line with its name. */
const Asked = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex min-h-row items-center gap-2 px-1">
    <span className="w-20 shrink-0 text-muted-foreground">{name}</span>
    {children}
  </div>
);

function NextDays({ days, today, atOnce }: { days: Day[]; today: Day; atOnce: number }) {
  if (days.length === 0) return "It is over: no day is to come.";
  return (
    <>
      Next:{" "}
      {days.map((day, index) => (
        <span key={day}>
          {index > 0 && " · "}
          <time dateTime={day} title={longDay(day)} className="whitespace-nowrap text-strong">
            {dayInWords(day, today)}
          </time>
        </span>
      ))}
      .{atOnce > 1 && ` ${atOnce} rows are there at once.`}
    </>
  );
}

const aDay: Property = { id: "day", position: 0, name: "", type: "date", deleted: false };

function DayButton({
  label,
  day,
  today,
  none,
  keep,
}: {
  label: string;
  day: Day | null;
  today: Day;
  /** What it says without a day. */
  none: string;
  keep: (day: Day | null) => void;
}) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const says = day === null ? none : dayInWords(day, today);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label={`${label}: ${says}`}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        onClick={(event) => setAt(event.currentTarget)}
      >
        {says}
        <ChevronDown />
      </Button>
      {at && (
        <DayPanel
          property={{ ...aDay, name: label }}
          value={day}
          today={today}
          label={label}
          at={at}
          keep={(next) => keep(typeof next === "string" ? next : null)}
          close={() => flushSync(() => setAt(null))}
        />
      )}
    </>
  );
}
