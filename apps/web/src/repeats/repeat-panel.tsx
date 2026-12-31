// When a Template makes a row by itself: how often, from when until when, into which Date
// and how long before its day, and whether it does for each row of another Database
// (repeat-each.tsx). Nothing counts before it is
// confirmed, as each change makes rows and takes others away. It shows the next three days.

import { Filled, slot } from "../filled.tsx";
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
import { t } from "@loom/language";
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
import {
  DayThere,
  daysForEach,
  ForEach,
  TakesOver,
  useLinked,
  useThere,
  type There,
} from "./repeat-each.tsx";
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
      ? t("repeats.panel.dailyNotes")
      : database.template !== undefined
        ? t("repeats.panel.inTemplate")
        : null;
  return (
    <Panel
      open
      anchor={at}
      title={t("repeats.panel.title", { title: pageTitle(page) })}
      label={t("repeats.panel.repeat")}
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
  const giveEach = (part: Partial<NonNullable<Repeat["each"]>>) =>
    setDraft(({ each, ...was }) => (each ? { ...was, each: tidyEach({ ...each, ...part }) } : was));
  const linked = useLinked(databaseId, setup);
  const there = useThere(databaseId, setup, draft);
  /** Each begins on a day of its own, which says the rest where nothing is given. */
  const hasItsOwn = draft.each?.begins !== undefined;

  const numbers = {
    every: Number(every),
    ...(draft.unit === "month" && monthday !== null ? { monthday: Number(monthday) } : {}),
  };
  const typedWrong = !isWhole(numbers.every, 999)
    ? t("repeats.panel.wrongEvery")
    : numbers.monthday !== undefined && !isWhole(numbers.monthday, 31)
      ? t("repeats.panel.wrongDay")
      : null;
  const repeat = typedWrong === null ? tidyRepeat({ ...draft, ...numbers }) : null;
  const isKnown = there !== undefined;
  const trouble =
    typedWrong ?? (repeat && isKnown ? repeatTrouble(setup, repeat, there ?? undefined) : null);
  const works = repeat && isKnown && trouble === null ? repeat : null;
  const plan = !works
    ? { next: [], atOnce: 0, begun: 0 }
    : there
      ? daysForEach(works, there, today)
      : {
          next: nextDays(works, today, 3),
          atOnce: plannedDays(works, today, addDays(today, works.ahead)).length,
          begun: 1,
        };

  const dates = propertiesOf(setup).filter(({ type }) => type === "date");
  const ahead = aheads(draft.ahead);
  const send = () => {
    if (!works || isSending) return;
    if (!isRow) {
      flushSync(closeRepeat);
      void setRepeat(queryClient, databaseId, page, works);
      return;
    }
    setIsSending(true);
    void repeatRow(queryClient, page, works).then((done) => {
      setIsSending(false);
      if (done) flushSync(closeRepeat);
    });
  };
  const on = tidyRepeat({ ...draft, unit: "week" }).weekdays ?? [];
  const from = (
    <DayButton
      label={t("repeats.panel.fromWhich")}
      day={draft.from}
      today={today}
      none={t("repeats.panel.today")}
      keep={(day) => give({ from: day ?? today })}
    />
  );
  const keepUntil = (day: Day | null) =>
    setDraft(({ until: _was, ...rest }) => (day ? { ...rest, until: day } : rest));
  const until = (
    <DayButton
      label={t("repeats.panel.untilWhich")}
      day={draft.until ?? null}
      today={today}
      none={t("repeats.panel.forGood")}
      keep={keepUntil}
    />
  );
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      {(linked.length > 0 || draft.each) && (
        <Asked name={t("repeats.panel.makes")}>
          <ForEach
            linked={linked}
            setup={setup}
            repeat={draft}
            give={(each) => {
              setDraft(({ each: _was, ...rest }) => (each ? { ...rest, each } : rest));
              // The day of its own month is what each begins with.
              if (each?.begins !== undefined && !now?.each) setMonthday(null);
            }}
          />
        </Asked>
      )}
      <Asked name={t("repeats.panel.every")}>
        <Input
          aria-label={t("repeats.panel.everyMany")}
          inputMode="numeric"
          className="w-14"
          value={every}
          aria-invalid={!isWhole(numbers.every, 999) || undefined}
          aria-describedby={why}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setEvery(event.target.value)}
        />
        <Picker
          label={t("repeats.panel.by")}
          size="default"
          now={draft.unit}
          choices={Object.values(units).map((id) => ({
            id,
            name: t(`repeats.panel.units.${id}`, { count: numbers.every || 0 }),
          }))}
          onPick={(unit) => give({ unit })}
        />
      </Asked>
      {draft.unit === "week" && (
        <div
          role="group"
          aria-label={t("repeats.panel.weekdays")}
          className="flex px-1 touch:-mx-1 touch:px-0"
        >
          {weekdayNames().map((name, index) => {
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
                  // One at least, but where each has a day of its own.
                  if (left.length > 0) give({ weekdays: left });
                  else if (hasItsOwn) setDraft(({ weekdays: _was, ...rest }) => rest);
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
        <Asked name={t("repeats.panel.onDay")}>
          <Input
            aria-label={t("repeats.panel.whichDay")}
            inputMode="numeric"
            className="w-14"
            value={monthday ?? (hasItsOwn ? "" : String(Number(draft.from.slice(8))))}
            aria-invalid={
              (numbers.monthday !== undefined && !isWhole(numbers.monthday, 31)) || undefined
            }
            aria-describedby={why}
            onFocus={(event) => event.target.select()}
            onChange={(event) =>
              setMonthday(hasItsOwn && event.target.value === "" ? null : event.target.value)
            }
          />
          {hasItsOwn && monthday === null && (
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">
              {t("repeats.panel.emptyDay")}
            </span>
          )}
          {(repeat?.monthday ?? 0) > 28 && (
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">
              {t("repeats.panel.orLast")}
            </span>
          )}
        </Asked>
      )}
      <Asked name={t("repeats.panel.from")}>
        {there ? (
          <DayThere
            label={t("repeats.panel.begins")}
            all={t("repeats.panel.oneForAll")}
            there={there}
            now={draft.each?.begins}
            onPick={(begins) => giveEach({ begins })}
          >
            {from}
          </DayThere>
        ) : (
          from
        )}
      </Asked>
      <Asked name={t("repeats.panel.until")}>
        {there ? (
          <DayThere
            label={t("repeats.panel.ends")}
            all={t("repeats.panel.oneForAll")}
            there={there}
            now={draft.each?.ends}
            onPick={(ends) => {
              if (ends) keepUntil(null);
              giveEach({ ends });
            }}
          >
            {until}
          </DayThere>
        ) : (
          until
        )}
      </Asked>
      {there && (
        <TakesOver
          setup={setup}
          there={there}
          repeat={draft}
          give={(takes) => giveEach({ takes })}
        />
      )}
      {dates.length > 0 && (
        <Asked name={t("repeats.panel.dayIn")}>
          <Picker<string | null>
            label={t("repeats.panel.whichDate")}
            size="default"
            now={dates.some(({ id }) => id === draft.date) ? draft.date! : null}
            choices={[
              ...dates.map(({ id, name }) => ({ id, name })),
              { id: null, name: t("repeats.panel.noDate") },
            ]}
            onPick={(date) =>
              setDraft(({ date: _was, ...rest }) => (date === null ? rest : { ...rest, date }))
            }
          />
        </Asked>
      )}
      <Asked name={t("repeats.panel.made")}>
        <Picker
          label={t("repeats.panel.howLong")}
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
        {trouble ??
          (works && (
            <NextDays
              days={plan.next}
              today={today}
              atOnce={plan.atOnce}
              {...(there ? { each: { ...there, begun: plan.begun } } : {})}
            />
          ))}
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
            {t("repeats.panel.stop")}
          </Button>
        )}
        <Button type="submit" disabled={!works || isSending}>
          <span className="grid place-items-center">
            <span className={cn("col-start-1 row-start-1", isSlow && "opacity-0")}>
              {now ? t("common.save") : t("repeats.panel.repeat")}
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

/** Without what isn't given any more. */
const tidyEach = ({ begins, ends, ...each }: Each): NonNullable<Repeat["each"]> => ({
  ...each,
  ...(begins === undefined ? {} : { begins }),
  ...(ends === undefined ? {} : { ends }),
});
type Each = {
  [Part in keyof NonNullable<Repeat["each"]>]: NonNullable<Repeat["each"]>[Part] | undefined;
} & { by: string };

/** One thing it asks, in a line with its name. */
const Asked = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex min-h-row items-center gap-2 px-1">
    <span className="w-20 shrink-0 text-muted-foreground">{name}</span>
    {children}
  </div>
);

function NextDays({
  days,
  today,
  atOnce,
  each,
}: {
  days: Day[];
  today: Day;
  atOnce: number;
  /** What it is for each of, and for how many a day is to come. */
  each?: Pick<There, "name" | "rows"> & { begun: number };
}) {
  if (days.length === 0) {
    return each ? t("repeats.panel.noDayYet", { database: each.name }) : t("repeats.panel.over");
  }
  return (
    <>
      <Filled text={t("repeats.panel.next", { days: slot })}>
        {days.map((day, index) => (
          <span key={day}>
            {index > 0 && " · "}
            <time dateTime={day} title={longDay(day)} className="whitespace-nowrap text-strong">
              {dayInWords(day, today)}
            </time>
          </span>
        ))}
      </Filled>
      {atOnce > 1 && ` ${t("repeats.panel.atOnce", { many: atOnce })}`}
      {each &&
        ` ${t("repeats.panel.begun", {
          count: each.rows.length,
          begun: each.begun,
          database: each.name,
        })}`}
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
          onlyDays
          keep={(next) => keep(typeof next === "string" ? next : null)}
          close={() => flushSync(() => setAt(null))}
        />
      )}
    </>
  );
}
