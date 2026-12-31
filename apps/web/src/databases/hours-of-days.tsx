// The hours of a week's days, or of one, with the rows that have a time: each stands as long as
// it takes, and those at the same time side by side. A press on a free hour starts a row there.
// The hours of a working day show, as far as the rows go, and the others on a press.

import { pageTitle, type Day, type Page, type RowColour } from "@loom/contract";
import {
  anHourAt,
  blocksIn,
  clockInWords,
  hoursOf,
  hoursShown,
  isDaySettable,
  longDay,
  type HourBlock,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { glide, resize, settled } from "@loom/ui/lib/motion";
import { ChevronDown } from "lucide-react";
import { use, useLayoutEffect, useRef, useState, type PointerEvent, type MouseEvent } from "react";
import { RowIcon } from "../pages/page-icon.tsx";
import type { MonthProps } from "./month-parts.tsx";
import { NewRowTitle } from "./new-row.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import { RowButtons } from "./row-buttons.tsx";
import { colouredCard } from "./row-colours.ts";
import { useFactsOfADay } from "./row-facts.ts";
import { RowLink } from "./row-link.tsx";
import { RowMenu } from "./row-menu.tsx";
import type { Moment } from "./use-day-moves.tsx";
import { useMinuteNow } from "./use-minute-now.ts";
import { rowMark } from "./use-staying-row.ts";

/** Leaves room at the left for the names of the hours. */
export const besideHours = "pl-12";
/** A press starts a row at the last half hour before it. */
const slot = 30;
/** For what is started without a pointer. */
const morning = 9;

export function HoursOfDays(props: MonthProps & { days: readonly Day[] }) {
  const { days, on, valuesOf, rows, naming, startOn, today, moves, colourOf, properties } = props;
  const factsOf = useFactsOfADay(props);
  const now = useMinuteNow();
  const [opened, setOpened] = useState({ early: false, late: false });
  /** How high it was as the person pressed for the other hours of a part. */
  const before = useRef<{ part: "early" | "late"; height: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!before.current || !frame.current) return;
    const { part, height: was } = before.current;
    before.current = null;
    const inside = frame.current.firstElementChild!;
    settled(frame.current);
    settled(inside);
    const is = frame.current.getBoundingClientRect().height;
    resize(frame.current, "height", [was, is]);
    // The hours that show already stay as they are, over the ones that come or under them.
    if (part === "early") glide(inside, { x: 0, y: was - is });
  }, [opened]);
  const stretch = { from: days[0]!, to: days.at(-1)! };
  const blocks = blocksIn(rows, { on, valuesOf, stretch });
  const starting = hoursOf(naming?.day);
  const needed = hoursShown([...[...blocks.values()].flat(), ...starting]);
  const shown = { from: opened.early ? 0 : needed.from, to: opened.late ? 24 : needed.to };
  const hours = Array.from({ length: shown.to - shown.from }, (_, nth) => shown.from + nth);
  const aimed = hoursOf(moves.aimedHours);
  const place = ({ from, to }: { from: number; to: number }) => ({
    top: `calc(var(--hour) * ${from / 60 - shown.from})`,
    height: `calc(var(--hour) * ${(to - from) / 60})`,
  });
  /** The minute that is under the pointer. */
  const minuteAt = (
    { currentTarget, clientY }: PointerEvent | MouseEvent,
    hoursThere: Element = currentTarget as Element,
  ) => {
    const { top, height } = hoursThere.getBoundingClientRect();
    return (shown.from + ((clientY - top) / height) * hours.length) * 60;
  };
  const isSettable = isDaySettable(on);
  const more = (part: "early" | "late", isNeeded: boolean) =>
    isNeeded && (
      <Button
        variant="ghost"
        size="xs"
        aria-expanded={opened[part]}
        className={part === "early" ? "mb-1 self-start" : "mt-1 self-start"}
        onClick={() => {
          before.current = { part, height: frame.current!.getBoundingClientRect().height };
          setOpened({ ...opened, [part]: !opened[part] });
        }}
      >
        <ChevronDown
          className={cn(
            "transition-transform",
            (part === "early") !== opened[part] && "rotate-180",
          )}
        />
        {t(
          opened[part]
            ? "databases.view.fewerHours"
            : part === "early"
              ? "databases.view.earlierHours"
              : "databases.view.laterHours",
        )}
      </Button>
    );
  return (
    <div className="flex flex-col pt-1.5 [--hour:3rem] touch:[--hour:5.5rem]">
      {more("early", needed.from > 0)}
      <div ref={frame}>
        <div className="flex">
          <div aria-hidden className="relative w-12 shrink-0 text-2xs text-muted-foreground">
            {hours.map((hour, nth) => (
              <span
                key={hour}
                className={cn(
                  "absolute right-1.5 whitespace-nowrap tabular-nums",
                  // The first one stands under the edge, as nothing is over it.
                  nth > 0 && "-translate-y-1/2",
                )}
                style={{ top: place({ from: hour * 60, to: hour * 60 }).top }}
              >
                {clockInWords(`${String(hour).padStart(2, "0")}:00`)}
              </span>
            ))}
          </div>
          <div className="relative flex min-w-0 flex-1 border-y border-r">
            <div aria-hidden className="absolute inset-0">
              {hours.slice(1).map((hour) => (
                <span
                  key={hour}
                  className="absolute inset-x-0 border-t"
                  style={{ top: place({ from: hour * 60, to: hour * 60 }).top }}
                />
              ))}
            </div>
            {days.map((day) => {
              const there = blocks.get(day) ?? [];
              const startsHere = starting.find((each) => each.day === day && !each.isFromBefore);
              return (
                <div
                  key={day}
                  data-hours-of={day}
                  {...moves.hourTarget((event) => ({ day, minute: minuteAt(event) }))}
                  className="relative min-w-0 flex-1 border-l"
                  style={{ height: place({ from: 0, to: hours.length * 60 }).height }}
                >
                  {startOn && (
                    <button
                      type="button"
                      // "+" over the hours is the one that a key goes to.
                      tabIndex={-1}
                      aria-label={t("databases.view.newAtHour", { day: longDay(day) })}
                      className="absolute inset-0 cursor-default outline-none"
                      onClick={(event) => {
                        const isPointed = event.detail > 0;
                        const minute = isPointed ? minuteAt(event) : morning * 60;
                        startOn(
                          anHourAt(day, Math.floor(minute / slot) * slot),
                          event.currentTarget,
                        );
                      }}
                    />
                  )}
                  {(there.length > 0 || startsHere) && (
                    <ul aria-label={t("databases.view.hoursOf", { day: longDay(day) })}>
                      {there.map((block) => (
                        <HourRow
                          key={block.row.id}
                          block={block}
                          style={{
                            ...place(block),
                            left: `${(block.column / block.columns) * 100}%`,
                            width: `${100 / block.columns}%`,
                          }}
                          facts={factsOf(block.row.id)}
                          colour={colourOf(block.row.id)}
                          momentAt={(event) => ({
                            day,
                            minute: minuteAt(
                              event,
                              event.currentTarget.closest("[data-hours-of]")!,
                            ),
                          })}
                          {...{ properties, moves, isSettable }}
                        />
                      ))}
                      {naming && startsHere && (
                        <li className="absolute inset-x-0 z-10 px-px" style={place(startsHere)}>
                          <span className="flex min-h-8 items-center rounded-md bg-popover shadow-card touch:min-h-11">
                            <NewRowTitle naming={naming} />
                          </span>
                        </li>
                      )}
                    </ul>
                  )}
                  {aimed
                    .filter((each) => each.day === day)
                    .map((each) => (
                      <span
                        key={each.from}
                        aria-hidden
                        data-aimed=""
                        className="pointer-events-none absolute inset-x-0 z-10 rounded-md ring-2 ring-landing ring-inset"
                        style={place(each)}
                      />
                    ))}
                  {now.day === day &&
                    day === today &&
                    now.minute >= shown.from * 60 &&
                    now.minute < shown.to * 60 && (
                      <span
                        aria-hidden
                        data-now=""
                        className="pointer-events-none absolute inset-x-0 z-10 h-0.5 -translate-y-1/2 bg-primary"
                        style={{ top: place({ from: now.minute, to: now.minute }).top }}
                      />
                    )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {more("late", needed.to < 24)}
    </div>
  );
}

/** All of it opens the row, but for its "…". Its lower edge draws it out. */
function HourRow({
  block,
  style,
  facts,
  colour,
  momentAt,
  properties,
  moves,
  isSettable,
}: Pick<MonthProps, "properties" | "moves"> & {
  block: HourBlock<Page>;
  style: Partial<Record<"top" | "height" | "left" | "width", string>>;
  facts: string[];
  colour: RowColour | null;
  momentAt: (event: PointerEvent<HTMLElement>) => Moment;
  isSettable: boolean;
}) {
  const { row, from, to, isFromBefore, goesOn } = block;
  const isOnlyRead = use(OnlyToRead);
  const isOneLine = to - from < 45;
  /** Beside others it has room for its title, and the hours at its side say when it is. */
  const isNarrow = block.columns > 1;
  return (
    <li
      {...rowMark(row.id)}
      {...moves.hourSource(row.id, "all", momentAt)}
      onKeyDown={moves.onKeyDown(row.id)}
      className={cn("group/row absolute p-px", moves.isDragged(row.id) && "opacity-50")}
      style={style}
    >
      <div
        className={cn(
          "relative flex h-full flex-col overflow-hidden rounded-md shadow-card",
          colour
            ? ["bg-popover", colouredCard[colour]] // The lines of the hours don't show through its fill.
            : "bg-background bg-linear-to-r from-chosen to-chosen",
          isFromBefore && "rounded-t-none",
          goesOn && "rounded-b-none",
        )}
      >
        <RowLink
          row={row}
          as="card"
          title={[pageTitle(row), ...facts].join(", ")}
          className={cn(
            "flex min-h-0 flex-1 gap-x-1.5 px-1.5 text-xs outline-none after:absolute after:inset-0 after:rounded-md hover:after:bg-accent focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset",
            isOneLine ? "items-center" : "flex-col py-1",
            // The words make room for "…" while it shows; a thumb's always does.
            !isOnlyRead &&
              !isNarrow &&
              "group-focus-within/row:pr-7 group-hover/row:pr-7 group-has-data-[state=open]/row:pr-7 touch:pr-11!",
          )}
        >
          <span className="flex max-w-full min-w-0 shrink-0 items-baseline gap-1 font-medium text-strong">
            {row.icon && <RowIcon icon={row.icon} />}
            <span className={isNarrow && !isOneLine ? "line-clamp-2 wrap-anywhere" : "truncate"}>
              {pageTitle(row)}
            </span>
          </span>
          {facts.length > 0 && (
            <span
              className={isNarrow ? "sr-only" : "min-w-0 truncate text-2xs text-muted-foreground"}
            >
              {facts.join(", ")}
            </span>
          )}
        </RowLink>
        {/* A shorter one has no room for them: they are on its Page. */}
        {to - from >= 90 && (
          <RowButtons
            row={row}
            properties={properties}
            onPressed={moves.onPressed(row.id)}
            className="px-1.5 pb-1.5"
          />
        )}
        <span
          className={cn(
            "absolute top-0 right-0 z-10",
            // It lies over the words there.
            isNarrow && "rounded-md group-hover/row:bg-popover touch:bg-popover",
          )}
        >
          <RowMenu row={row} days={moves.items(row)} size="icon-xs" />
        </span>
      </div>
      {isSettable && !goesOn && (
        <span
          aria-hidden
          data-row-end=""
          {...moves.hourSource(row.id, "end", momentAt)}
          className="absolute inset-x-0 bottom-0 z-20 h-2 cursor-ns-resize touch:hidden"
        />
      )}
    </li>
  );
}
