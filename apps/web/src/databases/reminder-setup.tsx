// When a Date, or a Formula that gives one, reminds of a row's day, in its Property's panel: a line for each reminder, with
// how many days before and at which time, or for a Date how long before its own. Each change
// counts at once.

import { Filled, slot } from "../filled.tsx";
import { longestBefore, maxReminders, type Property, type Reminder } from "@loom/contract";
import {
  remindersInWords,
  sameReminder,
  tidyReminders,
  usualMinutes,
  usualReminders,
} from "@loom/databases";
import { t } from "@loom/language";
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
import { daysChoice, idOfWhen, minutesChoice, whenFrom } from "./reminder-choices.ts";
import { TypedField } from "./typed-field.tsx";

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
  const change = (index: number, how: (reminder: Reminder) => Reminder) =>
    keep(now().map((each, at) => (at === index ? how(each) : each)));
  // A Formula gives whole days.
  const hasTimes = property.type === "date";
  const left = [
    ...usualReminders,
    ...(hasTimes ? usualMinutes.map((minutes) => ({ minutes })) : []),
  ].filter((each) => !reminders.some((one) => sameReminder(one, each)));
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
                hasTimes={hasTimes}
                change={(how) => change(index, how)}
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
      {reminders.some((each) => "minutes" in each) && (
        <p className="px-1 text-xs text-muted-foreground">
          {t("databases.setup.remind.needsTime")}
        </p>
      )}
      {reminders.length > 0 && <WhereItSays />}
    </div>
  );
}

function ReminderLine({
  name,
  reminder,
  hasTimes,
  change,
  drop,
}: {
  name: string;
  reminder: Reminder;
  /** Whether what it reminds of can have a time of its own. */
  hasTimes: boolean;
  change: (how: (reminder: Reminder) => Reminder) => void;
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
    change((now) => whenFrom(`${days}d`, now));
  };
  const keepTime = (time: string) => {
    if (time === "") {
      setTrouble({ of: "time", why: t("databases.setup.remind.timeTrouble") });
      return;
    }
    setTrouble(null);
    change((now) => ("at" in now ? { ...now, at: time.slice(0, 5) } : now));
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
            value={"at" in reminder ? String(reminder.before) : ""}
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
            now={idOfWhen(reminder)}
            choices={[
              ...daysChoice(reminder),
              { id: typed, name: t("databases.setup.remind.otherDays") },
              ...(hasTimes ? minutesChoice(reminder) : []),
            ]}
            onPick={(id) => (id === typed ? setIsTyping(true) : change((now) => whenFrom(id, now)))}
          />
        </span>
      )}
      {"at" in reminder && (
        <TypedField
          key={reminder.at}
          label={t("databases.setup.remind.whichTime", { reminder: name })}
          type="time"
          variant="time"
          value={reminder.at}
          keep={keepTime}
          {...wrong("time")}
        />
      )}
      <Drop
        label={t("databases.setup.remind.remove", { when: remindersInWords([reminder]) })}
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
export function WhereItSays() {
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
