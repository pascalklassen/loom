// The day it is where Loom runs. It moves on at midnight, on a computer that
// slept through it as soon as it wakes. What depends on the day in a Database (a
// Date's "Tomorrow", later a filter's "today") goes by this one, on every device.

import type { Day } from "@loom/contract";
import type { Clock } from "./clock.ts";
import { LiveStream } from "./live-stream.ts";

/** A new day is at most this late. */
const lookEveryMs = 10_000;

export class Today {
  readonly stream: LiveStream<Day, Day>;
  readonly close: () => void;

  constructor(clock: Clock) {
    let day = dayAt(clock.now());
    const look = () => {
      const now = dayAt(clock.now());
      if (now === day) return;
      day = now;
      this.stream.publish(day);
    };
    this.stream = new LiveStream<Day, Day>({ snapshot: () => dayAt(clock.now()) });
    this.close = clock.every(lookEveryMs, look);
  }
}

/** The day at a moment, in the computer's own time zone. */
export function dayAt(moment: number): Day {
  const at = new Date(moment);
  const year = String(at.getFullYear()).padStart(4, "0");
  return `${year}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

const two = (part: number) => String(part).padStart(2, "0");
