// How an open Page reaches the server. A context, so that a story brings a
// server of its own (page-samples.ts).

import type { PageServer } from "@loom/pages";
import { createContext } from "react";
import { streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";
import { takeAhead } from "./pages-ahead.ts";

/**
 * A call that nothing is heard of is given up and made again: its connection may be
 * gone without a word, and it is made once however often it is sent.
 */
const givenUp = () => ({ signal: AbortSignal.timeout(30_000) });

/** The server as one Page's copy sees it. */
export const loomServer = (pageId: string): PageServer => ({
  follow: (resumeFrom, signal) =>
    (resumeFrom === undefined && takeAhead(pageId, signal)) ||
    streamOf(client.page.subscribe({ pageId }, { lastEventId: resumeFrom, signal })),
  write: (input) => client.page.write({ pageId, ...input }, givenUp()),
  changesSince: (version, restoredAt) =>
    client.page.changesSince({ pageId, version, restoredAt }, givenUp()),
  update: (input) => client.page.update({ pageId, ...input }, givenUp()),
  setIcon: (input) => client.page.setIcon({ pageId, ...input }, givenUp()),
  endCopy: (input) => client.page.endCopy({ pageId, ...input }, givenUp()),
});

export const PageServerContext = createContext(loomServer);
