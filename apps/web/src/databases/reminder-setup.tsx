// When a Date, or a Formula that gives one, reminds of a row's day, in its Property's panel: a line for each reminder, with
// how many days before and at which time. Each change counts at once.

import { Filled, slot } from "../filled.tsx";
import { longestBefore, maxReminders, type Property, type Reminder } from "@loom/contract";
import { beforeInWords, remindersInWords, tidyReminders, usualReminders } from "@loom/databases";
import { t } from "@loom/language";
import { Input } from "@loom/ui/components/input";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { host } from "../host.ts";
import { useDevices } from "../settings/devices-query.ts";
import { devicesLink } from "../shell/links.ts";
import { databaseNow } from "./database-query.ts";
import { Drop } from "./panel-lines.tsx";
import { AddFrom, Picker } from "./picker.tsx";
import { changeProperty } from "./property-changes.ts";

const usualDays = [0, 1, 2, 3, 7, 14, 30];
/** Any number of days, typed. */
const typed = "typed";

const inOneLine = (reminder: Reminder) => {
  const words = remindersInWords([reminder]);
  return `${words[0]!.toUpperCase()}${words.slice(1)}`;
};

export function ReminderSetup({
  databaseId,
  property,
}: {
  databaseId: string;
  property: Property;
}) {
  const queryClient = useQueryClient();
  const reminders = property.remind ?? [];
  /** Right now: a field that is left keeps what it has as something else is pressed. */
  const now = () =>
    databaseNow(queryClient, databaseId)?.setup.properties.find(({ id }) => id === property.id)
      ?.remind ?? [];
  const keep = (next: readonly Reminder[]) =>
    void changeProperty(queryClient, databaseId, property, { remind: tidyReminders(next) });
  const change = (index: number, part: Partial<Reminder>) =>
    keep(now().map((each, at) => (at === index ? { ...each, ...part } : each)));
  const left = usualReminders.filter(
    (each) => !reminders.some(({ before, at }) => before === each.before && at === each.at),
  );
  return (
    <div className="flex flex-col gap-1.5">
      {reminders.length > 0 && (
        <>
          <p id="reminds" className="px-1 text-muted-foreground">
            {t("databases.setup.remind.me")}
          </p>
          <ul aria-labelledby="reminds" className="flex flex-col gap-1.5">
            {reminders.map((reminder, index) => (
              <ReminderLine
                // oxlint-disable-next-line react/no-array-index-key -- a line stays as its time changes
                key={index}
                name={t("databases.setup.remind.name", { number: String(index + 1) })}
                reminder={reminder}
                change={(part) => change(index, part)}
                drop={() => keep(now().toSpliced(index, 1))}
              />
            ))}
          </ul>
        </>
      )}
      {reminders.length < maxReminders ? (
        <AddFrom
          label={t(
            reminders.length === 0 ? "databases.setup.remind.me" : "databases.setup.remind.another",
          )}
          choices={left.map((each) => ({ id: inOneLine(each), name: inOneLine(each) }))}
          onAdd={(id) => keep([...now(), left.find((each) => inOneLine(each) === id)!])}
        />
      ) : (
        <p className="px-1 text-xs text-muted-foreground">
          {t("databases.setup.remind.most", { most: String(maxReminders) })}
        </p>
      )}
      {reminders.length > 0 && <WhereItSays />}
    </div>
  );
}

function ReminderLine({
  name,
  reminder: { before, at },
  change,
  drop,
}: {
  name: string;
  reminder: Reminder;
  change: (part: Partial<Reminder>) => void;
  drop: () => void;
}) {
  const [isTyping, setIsTyping] = useState(false);
  /** Why what is typed doesn't count: the field stays open with it. */
  const [trouble, setTrouble] = useState<{ of: "days" | "time"; why: string } | null>(null);
  const why = useId();
  const wrong = (of: "days" | "time") =>
    trouble?.of === of ? { "aria-invalid": true, "aria-describedby": why } : {};
  const keepDays = (words: string) => {
    const days = Number(words);
    if (!/^\s*\d+\s*$/.test(words) || days > longestBefore) {
      setTrouble({
        of: "days",
        why: t("databases.setup.remind.daysTrouble", { most: String(longestBefore) }),
      });
      return;
    }
    setTrouble(null);
    setIsTyping(false);
    change({ before: days });
  };
  const keepTime = (time: string) => {
    if (time === "") {
      setTrouble({ of: "time", why: t("databases.setup.remind.timeTrouble") });
      return;
    }
    setTrouble(null);
    change({ at: time.slice(0, 5) });
  };
  return (
    <li className="flex flex-wrap items-center gap-1.5">
      {isTyping ? (
        <>
          <TypedField
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- it was just asked for
            autoFocus
            label={t("databases.setup.remind.howMany", { reminder: name })}
            inputMode="numeric"
            className="w-14"
            value={String(before)}
            keep={keepDays}
            {...wrong("days")}
          />
          <span className="min-w-0 flex-1">{t("databases.setup.remind.daysBefore")}</span>
        </>
      ) : (
        <span className="flex min-w-0 flex-1">
          <Picker
            label={t("databases.setup.remind.whichDay", { reminder: name })}
            size="default"
            now={String(before)}
            choices={[
              ...[...new Set([...usualDays, before])]
                .toSorted((a, b) => a - b)
                .map((days) => ({ id: String(days), name: beforeInWords(days) })),
              { id: typed, name: t("databases.setup.remind.otherDays") },
            ]}
            onPick={(days) =>
              days === typed ? setIsTyping(true) : change({ before: Number(days) })
            }
          />
        </span>
      )}
      <TypedField
        key={at}
        label={t("databases.setup.remind.whichTime", { reminder: name })}
        type="time"
        variant="time"
        value={at}
        keep={keepTime}
        {...wrong("time")}
      />
      <Drop
        label={t("databases.setup.remind.remove", { when: remindersInWords([{ before, at }]) })}
        drop={drop}
      />
      {trouble && (
        <p id={why} role="alert" className="basis-full px-1 text-xs text-destructive">
          {trouble.why}
        </p>
      )}
    </li>
  );
}

/** Said while no Device would hear of it. The desktop app does by itself. */
function WhereItSays() {
  const devices = useDevices();
  if (host.kind === "desktop" || !devices || devices.some(({ push }) => push)) return null;
  return (
    <p className="px-1 text-xs text-muted-foreground">
      <Filled text={t("databases.setup.remind.nowhere", { settings: slot })}>
        <Link {...devicesLink} className="text-link underline underline-offset-4">
          {t("databases.setup.remind.turnOn")}
        </Link>
      </Filled>
    </p>
  );
}

/** A field that counts once it is left, or by Enter. */
function TypedField({
  label,
  value,
  keep,
  ...props
}: Pick<
  React.ComponentProps<typeof Input>,
  "type" | "variant" | "inputMode" | "className" | "autoFocus" | "aria-invalid" | "aria-describedby"
> & {
  label: string;
  value: string;
  keep: (words: string) => void;
}) {
  const [words, setWords] = useState(value);
  return (
    <Input
      aria-label={label}
      value={words}
      onChange={(event) => setWords(event.target.value)}
      onBlur={() => keep(words)}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.currentTarget.blur();
      }}
      {...props}
    />
  );
}
