// The server's implementation of `@loom/contract`. Every procedure is built
// from `base`, whose middleware enforces the procedure's caller kinds and
// turns domain errors into the wire's.

import { implement, ORPCError } from "@orpc/server";
import { callerAllowed, contract, contractVersion, type CallerKind } from "@loom/contract";
import { ReadOnlyDatabaseError } from "./db/database.ts";
import { ProjectError, type Projects } from "./projects/projects.ts";
import type { SettingsStore } from "./settings/settings.ts";
import type { Ticker } from "./ticker.ts";

/** Who is calling. Set from the credential, never from params. */
export interface Caller {
  kind: CallerKind;
}

export interface RpcContext {
  caller: Caller;
}

export interface RouterDeps {
  ticker: Ticker;
  projects: Projects;
  settings: SettingsStore;
  startedAt: number;
}

const projectErrorCodes = {
  invalid: "BAD_REQUEST",
  conflict: "CONFLICT",
  "not-found": "NOT_FOUND",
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
      if (error instanceof ReadOnlyDatabaseError) {
        throw new ORPCError("PRECONDITION_FAILED", { message: error.message });
      }
      throw error;
    }
  });

export function createRouter({ ticker, projects, settings, startedAt }: RouterDeps) {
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
    project: {
      list: base.project.list.handler(({ lastEventId, signal }) =>
        projects.live.follow(lastEventId, signal),
      ),
      add: base.project.add.handler(({ input }) => projects.add(input.path)),
      remove: base.project.remove.handler(({ input }) => {
        projects.remove(input.id);
        return { id: input.id };
      }),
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
