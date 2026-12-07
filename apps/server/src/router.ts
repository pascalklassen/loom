// The server's implementation of `@loom/contract`. Every procedure is built
// from `base`, whose middleware enforces the procedure's caller kinds.

import { implement, ORPCError } from "@orpc/server";
import { callerAllowed, contract, contractVersion, type CallerKind } from "@loom/contract";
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
  startedAt: number;
}

const base = implement(contract)
  .$context<RpcContext>()
  .use(({ context, procedure, next }) => {
    if (!callerAllowed(procedure["~orpc"].meta, context.caller.kind)) {
      throw new ORPCError("FORBIDDEN", { message: `Not callable by ${context.caller.kind}` });
    }
    return next();
  });

export function createRouter({ ticker, startedAt }: RouterDeps) {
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
  });
}

export type LoomRouter = ReturnType<typeof createRouter>;
