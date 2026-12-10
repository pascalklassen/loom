// Reports this client's presence to the server (docs/decisions/notifications.md,
// plan step 6.8): whether the page is on screen, how long ago its last input
// was, and which Sessions it shows. It reports when it starts, when the socket
// reconnects, when visibility or what it shows changes, at the first input
// after a quiet spell, and every 30 seconds while on screen. The server
// decides what that means.
//
// The desktop window reads input anywhere on the computer, and the lock, from
// its host (`system`); a browser counts input in its own page, and so does the
// desktop window where the system can't tell its idle time.

import { presenceHeartbeatMs, type PresenceReport } from "@loom/contract";

export interface SystemPresence {
  /** Null when the system can't tell (some Linux desktops). */
  idleMs: number | null;
  locked: boolean;
}

export interface PresenceReporterDeps {
  send(report: PresenceReport): Promise<unknown>;
  /** Calls `listener` each time the WebSocket (re)opens: the server forgot us. */
  onReconnect(listener: () => void): () => void;
  showing: { current(): readonly string[]; subscribe(listener: () => void): () => void };
  /** The desktop host's view of the computer; absent in a browser. */
  system?: {
    read(): Promise<SystemPresence>;
    onChange(listener: () => void): () => void;
  };
}

const inputEvents = ["pointerdown", "keydown", "touchstart", "wheel"] as const;

const visible = () => document.visibilityState === "visible";

/** Starts reporting; returns a function that stops it. */
export function startPresenceReporter(deps: PresenceReporterDeps): () => void {
  let lastInput = Date.now();
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const report = async () => {
    const system = await deps.system?.read().catch(() => undefined);
    const pageIdle = Date.now() - lastInput;
    await deps
      .send({
        visible: visible(),
        idleMs: Math.max(
          0,
          Math.round(system?.idleMs == null ? pageIdle : Math.min(system.idleMs, pageIdle)),
        ),
        locked: system?.locked ?? false,
        showing: [...deps.showing.current()],
      })
      // A failed report is retried by the next one, or on reconnect.
      .catch(() => {});
  };
  const send = () => void report();

  const beat = () => {
    clearInterval(heartbeat);
    heartbeat = visible() ? setInterval(send, presenceHeartbeatMs) : undefined;
  };

  const onInput = () => {
    const quiet = Date.now() - lastInput >= presenceHeartbeatMs;
    lastInput = Date.now();
    if (quiet) send();
  };
  const onVisibility = () => {
    // Bringing the page on screen (switching to the tab, unlocking the phone
    // on it) is the person's doing, so it counts as input.
    if (visible()) lastInput = Date.now();
    beat();
    send();
  };

  for (const type of inputEvents) {
    window.addEventListener(type, onInput, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", onVisibility);
  const stops = [
    deps.onReconnect(send),
    deps.showing.subscribe(send),
    deps.system?.onChange(send) ?? (() => {}),
  ];
  beat();
  send();

  return () => {
    clearInterval(heartbeat);
    for (const type of inputEvents) window.removeEventListener(type, onInput, { capture: true });
    document.removeEventListener("visibilitychange", onVisibility);
    for (const stop of stops) stop();
  };
}
