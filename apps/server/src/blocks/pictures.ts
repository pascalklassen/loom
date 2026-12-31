// Pictures of a Custom block or of a Page, which only the desktop app can take: the server
// asks the process that started it (`draw`, `drawn` in packages/contract/src/host.ts).

import { randomUUID } from "node:crypto";
import type { BlockRows } from "@loom/blocks";
import type { Drawn, HostToServer, PageDrawn, ServerToHost } from "@loom/contract";

/** Takes pictures of it, as far as the agent that asks may see it; null when that couldn't be done. */
export interface Pictures {
  /** What a Custom block draws of these rows, where a View has it draw any. */
  block: (pageId: string, rows: BlockRows | null) => Promise<Drawn | null>;
  /** How any other Page looks. */
  page: (pageId: string, asked: Omit<PageDrawn, "kind">) => Promise<Drawn | null>;
}

/** The host gives up after fifteen seconds. */
const longestMs = 20_000;

export function takenByHost(send: (message: ServerToHost) => void): {
  pictures: Pictures;
  /** Hands on what the host answered. */
  answered: (message: Extract<HostToServer, { type: "drawn" }>) => void;
} {
  const waiting = new Map<string, (drawn: Drawn | null) => void>();
  const ask = (pageId: string, what: Extract<ServerToHost, { type: "draw" }>["what"]) =>
    new Promise<Drawn | null>((resolve) => {
      const requestId = randomUUID();
      const done = (drawn: Drawn | null) => {
        clearTimeout(tooLate);
        waiting.delete(requestId);
        resolve(drawn);
      };
      const tooLate = setTimeout(() => done(null), longestMs);
      waiting.set(requestId, done);
      send({ type: "draw", requestId, pageId, what });
    });
  return {
    pictures: {
      block: (pageId, rows) => ask(pageId, { kind: "block", rows: rows && JSON.stringify(rows) }),
      page: (pageId, asked) => ask(pageId, { kind: "page", ...asked }),
    },
    answered: ({ requestId, drawn }) => waiting.get(requestId)?.(drawn),
  };
}
