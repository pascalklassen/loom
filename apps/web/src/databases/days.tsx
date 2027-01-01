// What a calendar and a timeline share as layouts of a View: their rows stand on the days a
// Date gives, and wait for it while a Formula works that out.

import { calendarSteps, timelineSteps } from "@loom/contract";
import {
  dayProperties,
  daysFrom,
  isDaySettable,
  isDone,
  stepName,
  untilOf,
  waitsOf,
} from "@loom/databases";
import { t } from "@loom/language";
import type { ReactNode } from "react";
import type { MenuOfChoices } from "../shell/tree-menu.tsx";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import {
  standsByNothing,
  type AboutView,
  type Layout,
  type ShownRows,
  type ToDraw,
} from "./layout.ts";
import type { CalendarProps } from "./month-parts.tsx";
import { NoRows } from "./no-rows.tsx";
import { NothingToGoBy } from "./nothing-to-go-by.tsx";
import { dayByDay, lineByLine } from "./rows-in-order.ts";
import { dayAt, dayOfNew, ViewCalendar } from "./view-calendar.tsx";
import { dayOfNewIn, ViewTimeline } from "./view-timeline.tsx";
import { dependencyItems } from "./waits.ts";

/** What both of them draw: its rows on their days, or what could give it days. */
function OnDays({
  of,
  layout,
  draw,
}: {
  of: ToDraw;
  layout: "calendar" | "timeline";
  draw: (shown: Omit<ShownRows, "order"> & Omit<CalendarProps, "step" | "startOn">) => ReactNode;
}) {
  const { page, database, view, change, narrow, rows, shown, broken, none } = of;
  const { setup, waits } = database;
  // Which day a row is on isn't known while the Formula that gives it waits.
  const daysWait = view.on !== null && waits(view.on);
  const slow = useAfter(daysWait, spinnerAfterMs);
  const from = daysFrom(setup, view);
  return (
    <>
      {from.on ? (
        <>
          {broken}
          {draw({
            ...shown,
            on: from.on,
            keep: rows.keep,
            staying: rows.staying,
            narrow,
            viewId: view.id,
            rows: daysWait ? [] : rows.listed,
            unsure: shown.unsure || daysWait,
          })}
        </>
      ) : (
        <NothingToGoBy
          {...{ layout, setup, view, change, narrow }}
          databaseId={page.id}
          lost={from.lost}
        />
      )}
      {daysWait && slow && (
        <p className="px-2 py-3 text-row text-muted-foreground">
          {t("databases.view.workingDays")}
        </p>
      )}
      {from.on && <NoRows why={none} isInset={!narrow} />}
    </>
  );
}

const daysComeFrom = (
  { database: { setup }, stands: { on }, change }: AboutView,
  label: string,
): MenuOfChoices[] => {
  const properties = dayProperties(setup);
  if (properties.length === 0) return [];
  return [
    {
      label,
      choices: properties.map(({ id, name }) => ({
        label: name,
        picked: id === on?.id,
        run: () => change({ on: id }),
      })),
    },
  ];
};

/** What a row holds of the Date that its day comes from. */
const heldDay = (held: unknown) => (typeof held === "string" ? held : null);

export const calendarLayout: Layout = {
  stands: ({ setup, view }) => {
    const { on } = daysFrom(setup, view);
    return { ...standsByNothing, isLaidOut: on !== null, on };
  },
  through: dayByDay,
  placeOfNew: (values, { view, stands: { on }, today, narrow }) => {
    if (!on || !isDaySettable(on)) return {};
    const shows = { at: dayAt(view.id, today), today, narrow, step: view.calendar.step };
    return { day: dayOfNew(heldDay(values[on.id]), shows) };
  },
  settings: (of) => {
    const { view, change, stands } = of;
    return [
      ...daysComeFrom(of, t("databases.view.daysFrom")),
      ...(stands.on
        ? [
            {
              label: t("databases.view.timeShown"),
              choices: calendarSteps.map((step) => ({
                label: stepName(step),
                picked: step === view.calendar.step,
                run: () => step !== view.calendar.step && change({ calendar: { step } }),
              })),
            },
          ]
        : []),
    ];
  },
  Draw: (of) => (
    <OnDays
      of={of}
      layout="calendar"
      draw={(shown) => (
        <ViewCalendar
          key={of.view.id}
          {...shown}
          isSorted={of.rows.isSorted}
          step={of.view.calendar.step}
          startOn={isDaySettable(shown.on) ? of.adding.startOn : null}
        />
      )}
    />
  ),
};

export const timelineLayout: Layout = {
  stands: ({ setup, view }) => {
    const { on } = daysFrom(setup, view);
    return { ...standsByNothing, isLaidOut: on !== null, on, until: untilOf(setup, view) };
  },
  through: lineByLine,
  placeOfNew: (values, { view, stands: { on }, today }) => {
    if (!on || !isDaySettable(on)) return {};
    const shows = { at: dayAt(view.id, today), today, step: view.timeline.step };
    return { day: dayOfNewIn(heldDay(values[on.id]), shows) };
  },
  settings: (of) => {
    const { page, database, view, change, queryClient, stands } = of;
    const { setup } = database;
    const { timeline } = view;
    const { on, until } = stands;
    const days = daysComeFrom(of, t("databases.view.startsOn"));
    if (!on) return days;
    return [
      ...days,
      {
        label: t("databases.view.endsOn"),
        choices: [
          {
            label: t("databases.view.noEnd"),
            picked: !until,
            run: () => change({ timeline: { ...timeline, until: null } }),
          },
          ...dayProperties(setup)
            .filter(({ id }) => id !== on.id)
            .map(({ id, name }) => ({
              label: name,
              picked: id === until?.id,
              run: () => change({ timeline: { ...timeline, until: id } }),
            })),
        ],
      },
      {
        label: t("databases.view.timeShown"),
        choices: timelineSteps.map((step) => ({
          label: stepName(step),
          picked: step === timeline.step,
          run: () => step !== timeline.step && change({ timeline: { ...timeline, step } }),
        })),
      },
      ...dependencyItems(queryClient, {
        databaseId: page.id,
        setup,
        dates:
          isDaySettable(on) && (!until || isDaySettable(until))
            ? { from: on.id, until: until?.id ?? null }
            : null,
      }),
    ];
  },
  Draw: (of) => {
    const { setup, valuesOf } = of.database;
    const waiting = waitsOf(setup, of.page.id);
    return (
      <OnDays
        of={of}
        layout="timeline"
        draw={(shown) => (
          <ViewTimeline
            key={of.view.id}
            {...shown}
            until={of.stands.until}
            step={of.view.timeline.step}
            dependencies={
              waiting && { by: waiting.by, isDone: (id) => isDone(setup, valuesOf(id)) }
            }
            startOn={null}
          />
        )}
      />
    );
  },
};
