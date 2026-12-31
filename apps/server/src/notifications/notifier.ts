// The Notifier: decides which Devices get a push for a Waiting point, and sends
// it.
//
// - A new Waiting point is pushed only while the owner is away. One still
//   open when the owner turns away is pushed then.
// - Not to a Device that shows its Session on screen.
// - Once per Device and Waiting point, and at most once per Device and
//   Session in 5 seconds; one held back by that is pushed at the next turn
//   to away, if still open.
// - Each push names the Waiting points still open, so the phone closes the
//   notifications for the others. A test push goes out whatever the presence.
// - A push service that no longer knows a subscription (404, 410) turns that
//   Device's push off.
// - What a Date reminds of goes to every Device with push, whatever the presence, and to the
//   desktop app, which is no Device.
//
// Logs carry a Device's id and the push service's status, never a payload.

import {
  type HostReminder,
  type PushMessage,
  type PushSubscription,
  type Session,
  type WaitingPoint,
} from "@loom/contract";
import { t } from "@loom/language";

export interface NotifierDeps {
  sessions: {
    get(id: string): Session | undefined;
    onWaitingOpened(listener: (sessionId: string, point: WaitingPoint) => void): () => void;
    openWaitingPoints(): { sessionId: string; point: WaitingPoint }[];
  };
  projects: { get(id: string): { name: string } | undefined };
  presence: {
    readonly present: boolean;
    showing(deviceId: string): ReadonlySet<string>;
    onChange(listener: (present: boolean) => void): () => void;
  };
  devices: {
    pushTargets(): { id: string; subscription: PushSubscription }[];
    pushSubscription(id: string): PushSubscription | null;
    setPush(id: string, subscription: null): unknown;
  };
  /**
   * Sends one payload; resolves to the push service's status. The service tries again for
   * so many seconds where the Device can't be reached, or for a few minutes.
   */
  send(subscription: PushSubscription, payload: string, ttlSeconds?: number): Promise<number>;
  /** Writes what a push says for the person, in their language. */
  say: (write: () => string) => string;
  /** Shows a reminder on the computer Loom runs on, where the desktop app does. */
  host?: ((reminder: HostReminder) => void) | undefined;
  log?: (line: string) => void;
  cooldownMs?: number;
}

/** Tags of open Waiting points a push names, newest first. */
const openTagLimit = 20;
const titleLimit = 80;
const bodyLimit = 180;

export class Notifier {
  readonly #deps: NotifierDeps;
  readonly #log: (line: string) => void;
  readonly #cooldownMs: number;
  /** `<device> <waiting point>` pairs already pushed. */
  readonly #pushed = new Set<string>();
  /** `<device> <session>` → when it was last pushed. */
  readonly #lastPush = new Map<string, number>();
  readonly #stops: (() => void)[];
  /** Sends in flight, for tests and a clean close. */
  #sending: Promise<unknown> = Promise.resolve();

  constructor(deps: NotifierDeps) {
    this.#deps = deps;
    this.#log = deps.log ?? ((line) => console.warn(line));
    this.#cooldownMs = deps.cooldownMs ?? 5000;
    this.#stops = [
      deps.sessions.onWaitingOpened((sessionId, point) => {
        if (!deps.presence.present) this.#track(this.#pushPoint(sessionId, point));
      }),
      deps.presence.onChange((present) => {
        if (!present) this.#track(this.#pushStillOpen());
      }),
    ];
  }

  /** Resolves once every push started so far has been answered. */
  settled(): Promise<void> {
    return this.#sending.then(() => undefined);
  }

  close(): void {
    for (const stop of this.#stops) stop();
  }

  /** Sends Device `deviceId` a test notification. False when it wasn't delivered. */
  async test(deviceId: string): Promise<boolean> {
    const subscription = this.#deps.devices.pushSubscription(deviceId);
    if (!subscription) return false;
    return this.#deliver(deviceId, subscription, {
      title: "Loom",
      body: this.#deps.say(() => t("server.notifications.test")),
      tag: "test",
      path: "/settings",
      open: this.#openTags(),
    });
  }

  /** Tells every Device that a day is near, by the reminder's id. It is worth so many seconds from now. */
  remind(id: string, message: Omit<PushMessage, "open">, ttlSeconds: number): void {
    const whole = {
      ...message,
      title: shorten(message.title, titleLimit),
      body: shorten(message.body, bodyLimit),
      open: this.#openTags(),
    };
    const { title, body, path } = whole;
    this.#deps.host?.({ id, title, body, path });
    for (const { id: device, subscription } of this.#deps.devices.pushTargets()) {
      this.#track(this.#deliver(device, subscription, whole, ttlSeconds));
    }
  }

  /** Never rejects: a failure to notify must not take the server down. */
  #track(work: Promise<unknown>): void {
    const settled = work.catch((error: unknown) =>
      this.#log(`[push] not sent: ${(error as Error).name}: ${(error as Error).message}`),
    );
    this.#sending = Promise.all([this.#sending, settled]);
  }

  /** Oldest first, so the newest ends up on top of the phone's list. */
  async #pushStillOpen(): Promise<void> {
    for (const { sessionId, point } of this.#deps.sessions.openWaitingPoints().toReversed()) {
      await this.#pushPoint(sessionId, point);
    }
  }

  async #pushPoint(sessionId: string, point: WaitingPoint): Promise<void> {
    const message = this.#message(sessionId, point);
    if (!message) return;
    const now = Date.now();
    const sends = this.#deps.devices.pushTargets().map(({ id, subscription }) => {
      const pair = `${id} ${point.id}`;
      const subject = `${id} ${sessionId}`;
      if (this.#pushed.has(pair)) return null;
      if (this.#deps.presence.showing(id).has(sessionId)) return null;
      if (now - (this.#lastPush.get(subject) ?? -Infinity) < this.#cooldownMs) return null;
      this.#pushed.add(pair);
      this.#lastPush.set(subject, now);
      return this.#deliver(id, subscription, message);
    });
    await Promise.all(sends);
  }

  #message(sessionId: string, point: WaitingPoint): PushMessage | null {
    const session = this.#deps.sessions.get(sessionId);
    if (!session) return null;
    const { projectId, workspaceId } = session;
    const project =
      projectId === null ? null : (this.#deps.projects.get(projectId)?.name ?? "Loom");
    // Up to the Session's own page.
    const inProject = projectId === null ? "" : `/projects/${projectId}`;
    const body =
      point.kind === "approval"
        ? point.title
        : (point.questions[0]?.question ??
          this.#deps.say(() => t("server.notifications.question")));
    return {
      title: shorten(
        `${project ?? this.#deps.say(() => t("things.allProjects"))}: ${session.title}`,
        titleLimit,
      ),
      body: shorten(body, bodyLimit),
      tag: `waiting:${point.id}`,
      path: `${inProject}${workspaceId ? `/workspaces/${workspaceId}` : ""}/chats/${session.id}`,
      open: this.#openTags(),
    };
  }

  #openTags(): string[] {
    return this.#deps.sessions
      .openWaitingPoints()
      .slice(0, openTagLimit)
      .map(({ point }) => `waiting:${point.id}`);
  }

  async #deliver(
    deviceId: string,
    subscription: PushSubscription,
    message: PushMessage,
    ttlSeconds?: number,
  ): Promise<boolean> {
    let status: number;
    try {
      status = await this.#deps.send(subscription, JSON.stringify(message), ttlSeconds);
    } catch (error) {
      this.#log(`[push] device ${deviceId}: not sent (${(error as Error).name})`);
      return false;
    }
    if (status >= 200 && status < 300) return true;
    if (status === 404 || status === 410) {
      this.#deps.devices.setPush(deviceId, null);
      this.#log(`[push] device ${deviceId}: subscription gone (${status}); push turned off`);
    } else {
      this.#log(`[push] device ${deviceId}: refused (${status})`);
    }
    return false;
  }
}

function shorten(text: string, limit: number): string {
  const line = text.replaceAll(/\s+/g, " ").trim();
  return line.length <= limit ? line : `${line.slice(0, limit - 1)}…`;
}
