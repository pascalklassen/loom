// The day it is where Loom runs. It moves on at midnight, on a computer that
// slept through it as soon as it wakes, and with the time zone when the person
// is in another one. What depends on the day in a Database (a Date's "Tomorrow",
// later a filter's "today") goes by this one, on every device, and so does the time a
// row was made.

import type { Day } from "@loom/contract";
import type { Moment } from "@loom/databases";
import { timeZoneHere } from "@loom/language";
import type { Clock } from "./clock.ts";
import { LiveStream } from "./live-stream.ts";

/** A new day is at most this late. */
const lookEveryMs = 10_000;

export class Today {
  readonly stream: LiveStream<Day, Day>;
  readonly timeZone: LiveStream<string, string>;
  readonly close: () => void;
  readonly #clock: Clock;

  constructor(clock: Clock) {
    this.#clock = clock;
    let told = this.day;
    let zone = timeZoneHere();
    this.stream = new LiveStream<Day, Day>({ snapshot: () => this.day });
    this.timeZone = new LiveStream<string, string>({ snapshot: timeZoneHere });
    this.close = clock.every(lookEveryMs, () => {
      seeTimeZone();
      if (zone !== timeZoneHere()) {
        zone = timeZoneHere();
        this.timeZone.publish(zone);
      }
      if (told === this.day) return;
      told = this.day;
      this.stream.publish(told);
    });
  }

  get day(): Day {
    return dayAt(this.#clock.now());
  }
}

/**
 * Node reads the computer's time zone when it starts, and again only when `TZ` changes,
 * of which taking away one that isn't set is enough.
 */
function seeTimeZone(): void {
  if (process.env.TZ === undefined) delete process.env.TZ;
}

/** The day at a moment, in the computer's own time zone. */
export function dayAt(moment: number): Day {
  const at = new Date(moment);
  const year = String(at.getFullYear()).padStart(4, "0");
  return `${year}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/** The day and the time at a moment, by the same clock: "2027-01-05T09:00". */
export function momentAt(moment: number): Moment {
  const at = new Date(moment);
  return `${dayAt(moment)}T${two(at.getHours())}:${two(at.getMinutes())}`;
}

const two = (part: number) => String(part).padStart(2, "0");
