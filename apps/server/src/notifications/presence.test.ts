// Presence (docs/decisions/notifications.md, plan step 6.8): "away" follows
// input, being on screen, the lock and disconnects, and unknown is away.

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PresenceReport } from "@loom/contract";
import { Presence } from "./presence.ts";

const minute = 60_000;
const report = (overrides: Partial<PresenceReport> = {}): PresenceReport => ({
  visible: true,
  idleMs: 0,
  locked: false,
  showing: [],
  ...overrides,
});

let presence: Presence;
let changes: boolean[];
beforeEach(() => {
  vi.useFakeTimers();
  presence = new Presence();
  changes = [];
  presence.onChange((present) => changes.push(present));
});
afterEach(() => {
  presence.close();
  vi.useRealTimers();
});

test("with no client at all the owner is away", () => {
  expect(presence.present).toBe(false);
});

test("a client on screen with recent input is present, until three minutes pass without input", () => {
  // Input 10 s ago, then a heartbeat every 30 s with no new input.
  let idleMs = 10_000;
  presence.report("phone", "d1", report({ idleMs }));
  while (idleMs + 30_000 < 3 * minute) {
    vi.advanceTimersByTime(30_000);
    idleMs += 30_000;
    presence.report("phone", "d1", report({ idleMs }));
    expect(presence.present).toBe(true);
  }
  vi.advanceTimersByTime(3 * minute - idleMs - 1);
  expect(presence.present).toBe(true);
  vi.advanceTimersByTime(1);
  expect(presence.present).toBe(false);
  expect(changes).toEqual([true, false]);

  // New input brings the owner back.
  presence.report("phone", "d1", report({ idleMs: 0 }));
  expect(changes).toEqual([true, false, true]);
});

test("input longer ago than three minutes is away from the start", () => {
  presence.report("phone", "d1", report({ idleMs: 3 * minute }));
  expect(presence.present).toBe(false);
  expect(changes).toEqual([]);
});

test("a page off screen is away, however recent its input", () => {
  presence.report("tab", "d1", report());
  presence.report("tab", "d1", report({ visible: false }));
  expect(presence.present).toBe(false);
  expect(changes).toEqual([true, false]);
});

test("a locked desktop is away, and unlocking it is present again", () => {
  presence.report("desktop", undefined, report({ idleMs: 5_000 }));
  presence.report("desktop", undefined, report({ idleMs: 6_000, locked: true }));
  expect(presence.present).toBe(false);
  presence.report("desktop", undefined, report({ idleMs: 0 }));
  expect(presence.present).toBe(true);
  expect(changes).toEqual([true, false, true]);
});

test("a disconnected client no longer counts, and the others still do", () => {
  presence.report("desktop", undefined, report());
  presence.report("phone", "d1", report());
  presence.disconnect("desktop");
  expect(presence.present).toBe(true);
  presence.disconnect("phone");
  expect(presence.present).toBe(false);
  expect(changes).toEqual([true, false]);
});

test("a client that stops reporting is unknown after a minute, so away", () => {
  presence.report("phone", "d1", report());
  vi.advanceTimersByTime(minute - 1);
  expect(presence.present).toBe(true);
  vi.advanceTimersByTime(1);
  expect(presence.present).toBe(false);
  expect(changes).toEqual([true, false]);
});

test("a Device shows the Sessions its clients on screen report", () => {
  const a = "11111111-1111-4111-8111-111111111111";
  const b = "22222222-2222-4222-8222-222222222222";
  presence.report("phone-tab-1", "phone", report({ showing: [a], idleMs: 10 * minute }));
  presence.report("phone-tab-2", "phone", report({ showing: [b], visible: false }));
  presence.report("laptop", "laptop", report({ showing: [b] }));
  // Shown, though the owner is away: the screen is on.
  expect([...presence.showing("phone")]).toEqual([a]);
  expect([...presence.showing("laptop")]).toEqual([b]);
  expect([...presence.showing("tablet")]).toEqual([]);
  vi.advanceTimersByTime(minute);
  expect([...presence.showing("phone")]).toEqual([]);
});
