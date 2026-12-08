// Presence (docs/decisions/notifications.md, plan step 6.8): each client
// reports, over its WebSocket, whether it is on screen, how long ago its last
// input was, and which Sessions it shows. The server stamps each report and
// works out whether the owner is present or away; unknown counts as away.

import { z } from "zod";
import { defineContract, procedure } from "./procedure.ts";
import { sessionId } from "./session.ts";

/** How recent input must be for a client on screen to count as present. */
export const presenceInputWindowMs = 3 * 60 * 1000;
/** A client's report older than this is unknown, so away. */
export const presenceStaleMs = 60 * 1000;
/** How often a client on screen reports, with nothing new to say. */
export const presenceHeartbeatMs = 30 * 1000;

export const presenceReport = z.object({
  /** The page is on screen: `document.visibilityState` is "visible". */
  visible: z.boolean(),
  /**
   * Milliseconds since the last input: in the page, or anywhere on the
   * computer for the desktop window. Sent instead of a time, so the server's
   * clock is the only one.
   */
  idleMs: z.int().nonnegative(),
  /** The desktop window only: the screen is locked or the computer sleeps. */
  locked: z.boolean().default(false),
  /** The Sessions whose Waiting cards are on screen. */
  showing: z.array(sessionId).max(100).default([]),
});
export type PresenceReport = z.infer<typeof presenceReport>;

export const presenceState = z.object({
  /** Some client is on screen with input in the last three minutes. */
  present: z.boolean(),
});
export type PresenceState = z.infer<typeof presenceState>;

export const presenceContract = defineContract({
  /**
   * The calling client's presence, replacing its last report. Only over the
   * WebSocket: the report lasts as long as the connection. BAD_REQUEST over
   * plain HTTP.
   */
  report: procedure({ permission: "read", callers: ["person"] }).input(presenceReport),
  /** Whether the owner is present now. */
  state: procedure({ permission: "read", callers: ["person"] }).output(presenceState),
});
