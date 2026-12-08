// The server's implementation of `@loom/contract`. Every procedure is built
// from `base`, whose middleware enforces the procedure's caller kinds and
// turns domain errors into the wire's.

import { implement, ORPCError } from "@orpc/server";
import { callerAllowed, contract, contractVersion, type CallerKind } from "@loom/contract";
import type { Credentials } from "./credentials.ts";
import { ReadOnlyDatabaseError } from "./db/database.ts";
import { DeviceError, type Devices } from "./devices/devices.ts";
import type { Notifier } from "./notifications/notifier.ts";
import type { Presence } from "./notifications/presence.ts";
import { acceptableEndpoint } from "./notifications/web-push.ts";
import type { Doctor } from "./doctor/doctor.ts";
import { ProjectError, type Projects } from "./projects/projects.ts";
import { SessionError, type Sessions } from "./sessions/sessions.ts";
import type { SettingsStore } from "./settings/settings.ts";
import { TaskError, type Tasks } from "./tasks/tasks.ts";
import type { Ticker } from "./ticker.ts";

/** Who is calling. Set from the credential, never from params. */
export interface Caller {
  kind: CallerKind;
  /** The Device a browser signed in as; absent for the desktop window and the CLI. */
  deviceId?: string;
}

export interface RpcContext {
  caller: Caller;
  /** The WebSocket the call came over; absent for plain HTTP calls. */
  client?: { id: string };
}

export interface RouterDeps {
  ticker: Ticker;
  projects: Projects;
  sessions: Sessions;
  settings: SettingsStore;
  tasks: Tasks;
  doctor: Doctor;
  devices: Devices;
  presence: Presence;
  notifier: Notifier;
  /** The VAPID public key browsers subscribe with. */
  vapidPublicKey: string;
  credentials: Credentials;
  /** Where sign-in links point: the first public origin, else the server's own. */
  linkOrigin: () => string;
  startedAt: number;
}

const projectErrorCodes = {
  invalid: "BAD_REQUEST",
  conflict: "CONFLICT",
  "not-found": "NOT_FOUND",
} as const;

const domainErrorCodes = {
  invalid: "BAD_REQUEST",
  "not-found": "NOT_FOUND",
  conflict: "CONFLICT",
} as const;

const sessionErrorCodes = {
  invalid: "BAD_REQUEST",
  "not-found": "NOT_FOUND",
  conflict: "CONFLICT",
} as const;

const base = implement(contract)
  .$context<RpcContext>()
  .use(async ({ context, procedure, next }) => {
    if (!callerAllowed(procedure["~orpc"].meta, context.caller.kind)) {
      throw new ORPCError("FORBIDDEN", { message: `Not callable by ${context.caller.kind}` });
    }
    try {
      return await next();
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new ORPCError(projectErrorCodes[error.reason], { message: error.message });
      }
      if (error instanceof SessionError) {
        throw new ORPCError(sessionErrorCodes[error.reason], { message: error.message });
      }
      if (error instanceof TaskError) {
        throw new ORPCError(domainErrorCodes[error.reason], { message: error.message });
      }
      if (error instanceof DeviceError) {
        throw new ORPCError(domainErrorCodes[error.reason], { message: error.message });
      }
      if (error instanceof ReadOnlyDatabaseError) {
        throw new ORPCError("PRECONDITION_FAILED", { message: error.message });
      }
      throw error;
    }
  });

export function createRouter({
  ticker,
  projects,
  sessions,
  settings,
  tasks,
  doctor,
  devices,
  presence,
  notifier,
  vapidPublicKey,
  credentials,
  linkOrigin,
  startedAt,
}: RouterDeps) {
  return base.router({
    system: {
      health: base.system.health.handler(() => ({
        status: "ok" as const,
        contractVersion,
        uptimeMs: performance.now() - startedAt,
      })),
      ticks: base.system.ticks.handler(({ input, lastEventId, signal }) =>
        ticker.stream(input.rate).follow(lastEventId, signal),
      ),
    },
    doctor: {
      run: base.doctor.run.handler(() => doctor.run()),
      fix: base.doctor.fix.handler(({ input }) => doctor.fix(input.action)),
    },
    device: {
      list: base.device.list.handler(({ lastEventId, signal }) =>
        devices.live.follow(lastEventId, signal),
      ),
      self: base.device.self.handler(({ context }) => ({
        deviceId: context.caller.deviceId ?? null,
      })),
      rename: base.device.rename.handler(({ input }) => devices.rename(input.id, input.name)),
      revoke: base.device.revoke.handler(({ input }) => {
        devices.revoke(input.id);
        return { id: input.id };
      }),
      link: base.device.link.handler(() => {
        const { code, expiresAt } = credentials.issueLinkCode();
        return { url: `${linkOrigin()}/login#${code}`, expiresAt };
      }),
      pushKey: base.device.pushKey.handler(() => ({ publicKey: vapidPublicKey })),
      subscribePush: base.device.subscribePush.handler(({ input, context }) => {
        const id = context.caller.deviceId;
        if (id === undefined) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Only a browser signed in as a device can get notifications.",
          });
        }
        if (!acceptableEndpoint(input.endpoint)) {
          throw new ORPCError("BAD_REQUEST", { message: "That push service isn't on https." });
        }
        return devices.setPush(id, input);
      }),
      unsubscribePush: base.device.unsubscribePush.handler(({ input }) =>
        devices.setPush(input.id, null),
      ),
      testPush: base.device.testPush.handler(async ({ input }) => ({
        delivered: await notifier.test(input.id),
      })),
    },
    presence: {
      report: base.presence.report.handler(({ input, context }) => {
        if (!context.client) {
          throw new ORPCError("BAD_REQUEST", {
            message: "Presence is reported over the WebSocket",
          });
        }
        presence.report(context.client.id, context.caller.deviceId, input);
      }),
      state: base.presence.state.handler(() => ({ present: presence.present })),
    },
    project: {
      list: base.project.list.handler(({ lastEventId, signal }) =>
        projects.live.follow(lastEventId, signal),
      ),
      add: base.project.add.handler(({ input }) => projects.add(input.path)),
      update: base.project.update.handler(({ input }) => projects.update(input)),
      remove: base.project.remove.handler(({ input }) => {
        projects.remove(input.id);
        return { id: input.id };
      }),
    },
    session: {
      list: base.session.list.handler(({ lastEventId, signal }) =>
        sessions.live.follow(lastEventId, signal),
      ),
      openWaiting: base.session.openWaiting.handler(() =>
        sessions
          .openWaitingPoints()
          .map(({ sessionId, point }) => ({ sessionId, waitingId: point.id })),
      ),
      subscribe: base.session.subscribe.handler(({ input, lastEventId, signal }) =>
        sessions.follow(input.sessionId, lastEventId, signal),
      ),
      create: base.session.create.handler(({ input }) => sessions.create(input)),
      send: base.session.send.handler(({ input }) => sessions.send(input.sessionId, input.text)),
      answer: base.session.answer.handler(({ input }) =>
        sessions.answer(input.sessionId, input.waitingId, input.answer, input.client),
      ),
      resume: base.session.resume.handler(({ input }) => sessions.resume(input.sessionId)),
      stop: base.session.stop.handler(({ input }) => sessions.stop(input.sessionId)),
    },
    task: {
      list: base.task.list.handler(({ lastEventId, signal }) =>
        tasks.live.follow(lastEventId, signal),
      ),
      subscribe: base.task.subscribe.handler(({ input, lastEventId, signal }) =>
        tasks.follow(input.taskId, lastEventId, signal),
      ),
      create: base.task.create.handler(({ input }) => tasks.create(input)),
      retrySetup: base.task.retrySetup.handler(({ input }) => tasks.retrySetup(input.taskId)),
      startAnyway: base.task.startAnyway.handler(({ input }) => tasks.startAnyway(input.taskId)),
      changes: base.task.changes.handler(({ input }) => tasks.changes(input.taskId)),
      fileDiff: base.task.fileDiff.handler(({ input }) => tasks.fileDiff(input.taskId, input.path)),
      sendNotes: base.task.sendNotes.handler(({ input }) =>
        tasks.sendNotes(input.taskId, input.notes),
      ),
      runCheck: base.task.runCheck.handler(({ input }) => tasks.runCheck(input.taskId)),
      stopCheck: base.task.stopCheck.handler(({ input }) => tasks.stopCheck(input.taskId)),
      sendCheck: base.task.sendCheck.handler(({ input }) => tasks.sendCheck(input.taskId)),
      land: base.task.land.handler(({ input }) =>
        tasks.land(input.taskId, {
          route: input.route,
          ...(input.checkOverride ? { checkOverride: input.checkOverride } : {}),
          ...(input.title ? { title: input.title } : {}),
        }),
      ),
      close: base.task.close.handler(({ input }) =>
        tasks.close(input.taskId, input.discard ? { discard: true } : {}),
      ),
    },
    settings: {
      get: base.settings.get.handler(({ lastEventId, signal }) =>
        settings.live.follow(lastEventId, signal),
      ),
      update: base.settings.update.handler(({ input }) => settings.update(input)),
    },
  });
}

export type LoomRouter = ReturnType<typeof createRouter>;
