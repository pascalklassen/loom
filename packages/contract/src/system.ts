// The server itself: how it is, what day it has, and a demo of a live subscription.

import { z } from "zod";
import { day } from "./database-setup.ts";
import { liveOutput } from "./live.ts";
import { defineContract, procedure } from "./procedure.ts";

export const health = z.object({
  status: z.literal("ok"),
  contractVersion: z.int(),
  /** Milliseconds since the server started. */
  uptimeMs: z.number().nonnegative(),
});
export type Health = z.infer<typeof health>;

export const tickRate = z.int().min(1).max(20);
export const ticksInput = z.object({ rate: tickRate });

export const ticksSnapshot = z.object({ rate: tickRate, count: z.int().nonnegative() });
export type TicksSnapshot = z.infer<typeof ticksSnapshot>;

export const tick = z.object({ count: z.int().positive(), at: z.number() });
export type Tick = z.infer<typeof tick>;

export const system = defineContract({
  health: procedure({ permission: "read", callers: ["person", "agent"] }).output(health),
  /**
   * The day it is where Loom runs, then each new one as it begins. Whatever in a
   * Database depends on today goes by this, never by a window's own clock.
   */
  today: procedure({ permission: "read", callers: ["person"] }).output(liveOutput(day, day)),
  /**
   * The time zone Loom runs in, then each other one. A moment that is part of a Database,
   * such as when a row was made, is shown by that clock too.
   */
  timeZone: procedure({ permission: "read", callers: ["person"] }).output(
    liveOutput(z.string(), z.string()),
  ),
  /** Counts up `rate` times a second. */
  ticks: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(ticksInput)
    .output(liveOutput(ticksSnapshot, tick)),
});
