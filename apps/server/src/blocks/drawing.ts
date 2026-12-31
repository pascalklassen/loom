// Pictures of Custom blocks, which only the desktop app can take: the server asks the process
// that started it (`draw-block`, `drawn-block` in packages/contract/src/host.ts).

import { randomUUID } from "node:crypto";
import type { DrawnBlock, HostToServer, ServerToHost } from "@loom/contract";

/** What a Custom block draws; null when that couldn't be found out. */
export type DrawBlock = (pageId: string) => Promise<DrawnBlock | null>;

/** The host gives up after fifteen seconds. */
const longestMs = 20_000;

export function drawnByHost(send: (message: ServerToHost) => void): {
  draw: DrawBlock;
  /** Hands on what the host answered. */
  answered: (message: Extract<HostToServer, { type: "drawn-block" }>) => void;
} {
  const waiting = new Map<string, (drawn: DrawnBlock | null) => void>();
  return {
    draw: (pageId) =>
      new Promise((resolve) => {
        const requestId = randomUUID();
        const done = (drawn: DrawnBlock | null) => {
          clearTimeout(tooLate);
          waiting.delete(requestId);
          resolve(drawn);
        };
        const tooLate = setTimeout(() => done(null), longestMs);
        waiting.set(requestId, done);
        send({ type: "draw-block", requestId, pageId });
      }),
    answered: ({ requestId, drawn }) => waiting.get(requestId)?.(drawn),
  };
}
