// Pictures of a Custom block or of a Page, which only the desktop app can take: the server
// asks the process that started it (`draw`, `drawn` in packages/contract/src/host.ts).

import { randomUUID } from "node:crypto";
import type { BlockRows } from "@loom/blocks";
import type { Drawn, HostToServer, PageDrawn, ServerToHost } from "@loom/contract";

/** Takes pictures of a Page in windows that read Loom with this key; null when that couldn't be done. */
export type TakePictures = (
  pageId: string,
  what: Extract<ServerToHost, { type: "draw" }>["what"],
  key: string,
) => Promise<Drawn | null>;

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
  take: TakePictures;
  /** Hands on what the host answered. */
  answered: (message: Extract<HostToServer, { type: "drawn" }>) => void;
} {
  const waiting = new Map<string, (drawn: Drawn | null) => void>();
  const take: TakePictures = (pageId, what, key) =>
    new Promise<Drawn | null>((resolve) => {
      const requestId = randomUUID();
      const done = (drawn: Drawn | null) => {
        clearTimeout(tooLate);
        waiting.delete(requestId);
        resolve(drawn);
      };
      const tooLate = setTimeout(() => done(null), longestMs);
      waiting.set(requestId, done);
      send({ type: "draw", requestId, key, pageId, what });
    });
  return {
    take,
    answered: ({ requestId, drawn }) => waiting.get(requestId)?.(drawn),
  };
}

/** Pictures whose windows have a key for as long as they take. */
export function picturesWith(
  take: TakePictures,
  issueKey: () => { key: string; end: () => void },
): Pictures {
  const withKey = async (pageId: string, what: Parameters<TakePictures>[1]) => {
    const { key, end } = issueKey();
    try {
      return await take(pageId, what, key);
    } finally {
      end();
    }
  };
  return {
    block: (pageId, rows) => withKey(pageId, { kind: "block", rows: rows && JSON.stringify(rows) }),
    page: (pageId, asked) => withKey(pageId, { kind: "page", ...asked }),
  };
}
