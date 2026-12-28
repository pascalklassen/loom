// How an open Page reaches the server. A context, so that a story brings a
// server of its own (page-samples.ts).

import type { PageServer } from "@loom/pages";
import { createContext } from "react";
import { streamOf } from "../live/live-query.ts";
import { client } from "../rpc/client.ts";

/** The server as one Page's copy sees it. */
const loomServer = (pageId: string): PageServer => ({
  follow: (resumeFrom, signal) =>
    streamOf(client.page.subscribe({ pageId }, { lastEventId: resumeFrom, signal })),
  write: (input) => client.page.write({ pageId, ...input }),
  changesSince: (version) => client.page.changesSince({ pageId, version }),
  update: (input) => client.page.update({ pageId, ...input }),
});

export const PageServerContext = createContext(loomServer);
