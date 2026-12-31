// "Add sprints" in the "…" of a Database of Tasks (docs/adr/0025): how long one is and on
// which weekday it starts. It says from when to when the first one is before anything is made.

import type { Day, Page } from "@loom/contract";
import {
  addDays,
  dayWithoutYear,
  longDay,
  longestSprint,
  sprintDays,
  stepStart,
  weekdayOf,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Filled, slots } from "../filled.tsx";
import { pagePlaceLink } from "../shell/links.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { Picker } from "./picker.tsx";
import { addSprints } from "./sprints.ts";

export function AddSprintsPanel({
  page,
  today,
  at,
  close,
}: {
  page: Page;
  today: Day;
  /** Null while it is shut. */
  at: HTMLElement | null;
  close: () => void;
}) {
  return (
    <Panel
      open={at !== null}
      anchor={at}
      title={t("databases.sprints.add")}
      onClose={() => flushSync(close)}
    >
      <SprintsForm page={page} today={today} close={close} />
    </Panel>
  );
}

function SprintsForm({ page, today, close }: { page: Page; today: Day; close: () => void }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [weeks, setWeeks] = useState(2);
  /** From the week that today is in, so that there is a current one at once. */
  const [starts, setStarts] = useState(() => stepStart(today, "week"));
  const [isSending, setIsSending] = useState(false);
  const isSlow = useAfter(isSending, spinnerAfterMs);
  const first = sprintDays(starts, weeks);
  /** The last of each weekday up to today, in the order that a week has them. */
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(stepStart(today, "week"), index);
    return day > today ? addDays(day, -7) : day;
  });
  const send = async () => {
    if (isSending) return;
    setIsSending(true);
    const view = await addSprints(queryClient, page, { weeks, from: starts });
    setIsSending(false);
    if (view === null) return;
    flushSync(close);
    void router.navigate(pagePlaceLink(page, { view }));
  };
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <p className="px-1 text-pretty text-muted-foreground">
        {t("databases.sprints.about", { sprints: t("databases.sprints.many") })}
      </p>
      <Asked name={t("databases.sprints.length")}>
        <Picker
          label={t("databases.sprints.length")}
          size="default"
          now={String(weeks)}
          choices={Array.from({ length: longestSprint }, (_, index) => ({
            id: String(index + 1),
            name: t("databases.sprints.weeks", { count: index + 1 }),
          }))}
          onPick={(id) => setWeeks(Number(id))}
        />
      </Asked>
      <Asked name={t("databases.sprints.startsOn")}>
        <Picker
          label={t("databases.sprints.startsOn")}
          size="default"
          now={starts}
          choices={days.map((day) => ({ id: day, name: weekdayOf(day) }))}
          onPick={setStarts}
        />
      </Asked>
      <p className="border-t px-1 pt-2.5 text-muted-foreground">
        <Filled
          text={t("databases.sprints.first", { from: slots[0], to: slots[1] })}
          parts={[first.from, first.to].map((day) => (
            <time
              key={day}
              dateTime={day}
              title={longDay(day)}
              className="whitespace-nowrap text-strong"
            >
              {dayWithoutYear(day)}
            </time>
          ))}
        />
      </p>
      <Button type="submit" disabled={isSending} className="self-end">
        <span className="grid place-items-center">
          <span className={cn("col-start-1 row-start-1", isSlow && "opacity-0")}>
            {t("databases.sprints.add")}
          </span>
          {isSlow && <LoaderCircle aria-hidden className="col-start-1 row-start-1 animate-spin" />}
        </span>
      </Button>
    </form>
  );
}

const Asked = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex min-h-row items-center gap-2 px-1">
    <span className="w-20 shrink-0 text-muted-foreground">{name}</span>
    {children}
  </div>
);
