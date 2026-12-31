// How the pictures and files in a Page reach the server. A context, so that a story
// brings a server of its own (attachment-samples.ts).

import {
  attachmentArrival,
  attachmentPartUrl,
  attachmentUrl,
  type AttachmentArrival,
  type AttachmentState,
  type FetchedPicture,
} from "@loom/contract";
import { createContext } from "react";
import { client } from "../rpc/client.ts";
import { useConnection } from "../rpc/connection.ts";

export interface AttachmentServer {
  states: (
    ids: string[],
    signal?: AbortSignal,
  ) => Promise<{ id: string; state: AttachmentState }[]>;
  /** Says how much of one is there already. */
  begin: (id: string, size: number) => Promise<AttachmentArrival>;
  /**
   * Sends the bytes from `at` on. The answer says from where to go on. An error with a
   * `status` is the server's own; any other means that it wasn't reached.
   */
  send: (id: string, size: number, at: number, part: Blob) => Promise<AttachmentArrival>;
  /**
   * Has the server fetch its own copy of a picture on a website, or null when it can't.
   * Only for what the person pastes from elsewhere, never for what comes from Loom.
   */
  fetchPicture: (address: string) => Promise<FetchedPicture | null>;
  /** What the page at an address calls itself, or null. For the same addresses alone. */
  titleOf: (address: string) => Promise<string | null>;
  /** Where one is shown from, or saved from. */
  url: (id: string, name: string, options?: { save?: boolean }) => string;
}

export const loomAttachments: AttachmentServer = {
  states: (ids, signal) => client.attachment.states({ ids }, { signal }),
  begin: (id, size) => whileItHolds((signal) => client.attachment.begin({ id, size }, { signal })),
  async send(id, size, at, part) {
    const response = await whileItHolds((signal) =>
      fetch(attachmentPartUrl(id, { size, at }), { method: "POST", body: part, signal }),
    );
    // 409: it has another number of them, and says how many.
    if (!response.ok && response.status !== 409) {
      throw Object.assign(new Error(await response.text()), { status: response.status });
    }
    return attachmentArrival.parse(await response.json());
  },
  fetchPicture: async (address) => (await client.attachment.fetchPicture({ address })).picture,
  titleOf: async (address) => (await client.website.title({ address })).title,
  url: attachmentUrl,
};

/** What is still under way this long after the connection came back went into the old one. */
const lateMs = 5_000;

/**
 * Gives up a call once the connection is gone. One to a computer that fell asleep doesn't
 * fail for minutes, and whoever made it couldn't go on when that is awake again.
 */
async function whileItHolds<Answer>(
  call: (signal: AbortSignal) => Promise<Answer>,
): Promise<Answer> {
  const cut = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = useConnection.subscribe(({ open }) => {
    clearTimeout(timer);
    if (open) timer = setTimeout(() => cut.abort(), lateMs);
    else cut.abort();
  });
  try {
    return await call(cut.signal);
  } finally {
    stop();
    clearTimeout(timer);
  }
}

export const AttachmentServerContext = createContext(loomAttachments);
