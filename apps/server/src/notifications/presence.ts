// Presence (docs/decisions/notifications.md): whether the owner is present or
// away, from what each connected client last reported.
//
// A client counts as present while its report is fresh (under a minute old),
// it is on screen, it isn't a locked desktop, and its last input was under
// three minutes ago. The owner is present while any client is. Everything
// else, no clients at all included, is away.
//
// Time alone can turn presence to away (input ages, a report goes stale), so
// a timer wakes at the next moment that can happen and tells listeners.

import { presenceInputWindowMs, presenceStaleMs, type PresenceReport } from "@loom/contract";

interface Client {
  /** The Device a browser signed in as; absent for the desktop window. */
  deviceId: string | undefined;
  report: PresenceReport;
  /** When the server got the report. */
  reportedAt: number;
}

export interface PresenceOptions {
  inputWindowMs?: number;
  staleMs?: number;
}

export class Presence {
  readonly #clients = new Map<string, Client>();
  readonly #listeners = new Set<(present: boolean) => void>();
  readonly #inputWindowMs: number;
  readonly #staleMs: number;
  #present = false;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: PresenceOptions = {}) {
    this.#inputWindowMs = options.inputWindowMs ?? presenceInputWindowMs;
    this.#staleMs = options.staleMs ?? presenceStaleMs;
  }

  /** Replaces what client `clientId` (one WebSocket) last reported. */
  report(clientId: string, deviceId: string | undefined, report: PresenceReport): void {
    this.#clients.set(clientId, { deviceId, report, reportedAt: Date.now() });
    this.#update();
  }

  /** The client's connection closed: what it reported no longer counts. */
  disconnect(clientId: string): void {
    if (this.#clients.delete(clientId)) this.#update();
  }

  /** Whether the owner is present now. */
  get present(): boolean {
    return this.#present;
  }

  /** The Sessions that Device `deviceId` shows on a screen now. */
  showing(deviceId: string): ReadonlySet<string> {
    const now = Date.now();
    const shown = new Set<string>();
    for (const client of this.#clients.values()) {
      if (client.deviceId !== deviceId || !this.#onScreen(client, now)) continue;
      for (const sessionId of client.report.showing) shown.add(sessionId);
    }
    return shown;
  }

  /** Calls `listener` each time the owner turns present or away. */
  onChange(listener: (present: boolean) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Stops the timer; for a server that is closing. */
  close(): void {
    clearTimeout(this.#timer);
    this.#listeners.clear();
  }

  #onScreen(client: Client, now: number): boolean {
    return (
      now - client.reportedAt < this.#staleMs && client.report.visible && !client.report.locked
    );
  }

  #isPresent(client: Client, now: number): boolean {
    const lastInput = client.reportedAt - client.report.idleMs;
    return this.#onScreen(client, now) && now - lastInput < this.#inputWindowMs;
  }

  #update(): void {
    const now = Date.now();
    const present = [...this.#clients.values()].some((client) => this.#isPresent(client, now));
    this.#schedule(now);
    if (present === this.#present) return;
    this.#present = present;
    for (const listener of this.#listeners) listener(present);
  }

  /** Wakes when the earliest present client would stop counting. */
  #schedule(now: number): void {
    clearTimeout(this.#timer);
    let next = Infinity;
    for (const client of this.#clients.values()) {
      if (!this.#isPresent(client, now)) continue;
      const inputEnds = client.reportedAt - client.report.idleMs + this.#inputWindowMs;
      const staleAt = client.reportedAt + this.#staleMs;
      next = Math.min(next, inputEnds, staleAt);
    }
    if (next === Infinity) return;
    // Unreferenced: presence never keeps a server running.
    this.#timer = setTimeout(() => this.#update(), Math.max(0, next - now));
    this.#timer.unref?.();
  }
}
