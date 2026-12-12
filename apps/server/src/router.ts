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
import type { CheckoutFiles } from "./files/checkout-files.ts";
import type { Uploads } from "./files/uploads.ts";
import type { Layouts } from "./layouts/layouts.ts";
import { ProjectError, type Projects } from "./projects/projects.ts";
import { SessionError, type Sessions } from "./sessions/sessions.ts";
import type { SettingsStore } from "./settings/settings.ts";
import { WorkspaceError } from "./workspaces/workspace-error.ts";
import type { Workspaces } from "./workspaces/workspaces.ts";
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
  workspaces: Workspaces;
  layouts: Layouts;
  files: CheckoutFiles;
  uploads: Uploads;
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
      if (error instanceof SessionError || error instanceof WorkspaceError) {
        // A refusal a client acts on carries its code (docs/decisions/workspaces.md).
        throw new ORPCError(domainErrorCodes[error.reason], {
          message: error.message,
          ...(error.refusal ? { data: { reason: error.refusal } } : {}),
        });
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
  workspaces,
  layouts,
  files,
  uploads,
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
      create: base.session.create.handler(async ({ input }) =>
        sessions.create({
          ...input,
          images: await files.promptImages({ projectId: input.projectId }, input.images ?? []),
        }),
      ),
      send: base.session.send.handler(async ({ input }) => {
        const session = sessions.get(input.sessionId);
        // A Session that isn't there is refused by `send` itself.
        const images =
          session && input.images
            ? await files.promptImages(
                session.workspaceId
                  ? { workspaceId: session.workspaceId }
                  : { projectId: session.projectId },
                input.images,
              )
            : [];
        return sessions.send(input.sessionId, input.text, images);
      }),
      answer: base.session.answer.handler(({ input }) =>
        sessions.answer(input.sessionId, input.waitingId, input.answer, input.client),
      ),
      resume: base.session.resume.handler(({ input }) => sessions.resume(input.sessionId)),
      stop: base.session.stop.handler(({ input }) => sessions.stop(input.sessionId)),
    },
    layout: {
      get: base.layout.get.handler(({ input }) => layouts.get(input.workspaceId)),
      save: base.layout.save.handler(({ input }) => {
        layouts.save(input.workspaceId, input.layout);
        return { workspaceId: input.workspaceId };
      }),
      listNamed: base.layout.listNamed.handler(() => layouts.listNamed()),
      saveNamed: base.layout.saveNamed.handler(({ input }) => {
        layouts.saveNamed(input.name, input.layout);
        return { name: input.name };
      }),
      deleteNamed: base.layout.deleteNamed.handler(({ input }) => {
        if (!layouts.deleteNamed(input.name)) {
          throw new ORPCError("NOT_FOUND", { message: `There's no layout named ${input.name}` });
        }
        return { name: input.name };
      }),
    },
    files: {
      tree: base.files.tree.handler(({ input }) => files.tree(input.checkout)),
      read: base.files.read.handler(({ input }) => files.read(input.checkout, input.path)),
      save: base.files.save.handler(({ input }) =>
        files.save(input.checkout, input.path, input.content, input.base),
      ),
      upload: base.files.upload.handler(({ input }) =>
        uploads.keep(input.name, Buffer.from(input.data, "base64")),
      ),
    },
    git: {
      status: base.git.status.handler(({ input }) => workspaces.gitStatus(input.workspaceId)),
      diff: base.git.diff.handler(({ input }) =>
        workspaces.gitDiff(input.workspaceId, input.path, input.side),
      ),
      stage: base.git.stage.handler(({ input }) =>
        workspaces.stage(input.workspaceId, [input.path]),
      ),
      unstage: base.git.unstage.handler(({ input }) =>
        workspaces.unstage(input.workspaceId, [input.path]),
      ),
      stageHunk: base.git.stageHunk.handler(({ input }) =>
        workspaces.moveHunk(input.workspaceId, input.path, "unstaged", input.hunk, input.diffHash),
      ),
      unstageHunk: base.git.unstageHunk.handler(({ input }) =>
        workspaces.moveHunk(input.workspaceId, input.path, "staged", input.hunk, input.diffHash),
      ),
      stageAll: base.git.stageAll.handler(({ input }) =>
        workspaces.stage(input.workspaceId, "all"),
      ),
      unstageAll: base.git.unstageAll.handler(({ input }) =>
        workspaces.unstage(input.workspaceId, "all"),
      ),
      commit: base.git.commit.handler(({ input }) =>
        workspaces.commit(input.workspaceId, input.message),
      ),
      recentCommits: base.git.recentCommits.handler(({ input }) =>
        workspaces.recentCommits(input.workspaceId, input.limit),
      ),
      draftMessage: base.git.draftMessage.handler(async ({ input }) => ({
        message: await workspaces.draftMessage(input.workspaceId),
      })),
    },
    workspace: {
      list: base.workspace.list.handler(({ lastEventId, signal }) =>
        workspaces.live.follow(lastEventId, signal),
      ),
      subscribe: base.workspace.subscribe.handler(({ input, lastEventId, signal }) =>
        workspaces.follow(input.workspaceId, lastEventId, signal),
      ),
      create: base.workspace.create.handler(({ input }) => workspaces.create(input)),
      retrySetup: base.workspace.retrySetup.handler(({ input }) =>
        workspaces.retrySetup(input.workspaceId),
      ),
      startAnyway: base.workspace.startAnyway.handler(({ input }) =>
        workspaces.startAnyway(input.workspaceId),
      ),
      sessions: base.workspace.sessions.handler(({ input }) =>
        workspaces.sessions(input.workspaceId),
      ),
      startSession: base.workspace.startSession.handler(async ({ input }) =>
        workspaces.startSession(input.workspaceId, {
          text: input.text,
          images: await files.promptImages({ workspaceId: input.workspaceId }, input.images ?? []),
          ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
          ...(input.model ? { model: input.model } : {}),
        }),
      ),
      changes: base.workspace.changes.handler(({ input }) => workspaces.changes(input.workspaceId)),
      fileDiff: base.workspace.fileDiff.handler(({ input }) =>
        workspaces.fileDiff(input.workspaceId, input.path),
      ),
      sendNotes: base.workspace.sendNotes.handler(({ input }) =>
        workspaces.sendNotes(input.workspaceId, input.notes),
      ),
      runCheck: base.workspace.runCheck.handler(({ input }) =>
        workspaces.runCheck(input.workspaceId),
      ),
      stopCheck: base.workspace.stopCheck.handler(({ input }) =>
        workspaces.stopCheck(input.workspaceId),
      ),
      sendCheck: base.workspace.sendCheck.handler(({ input }) =>
        workspaces.sendCheck(input.workspaceId),
      ),
      land: base.workspace.land.handler(({ input }) =>
        workspaces.land(input.workspaceId, {
          route: input.route,
          ...(input.checkOverride ? { checkOverride: input.checkOverride } : {}),
          ...(input.title ? { title: input.title } : {}),
        }),
      ),
      close: base.workspace.close.handler(({ input }) =>
        workspaces.close(input.workspaceId, input.discard ? { discard: true } : {}),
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
