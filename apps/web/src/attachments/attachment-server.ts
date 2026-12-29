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

export interface AttachmentServer {
  states: (ids: string[]) => Promise<{ id: string; state: AttachmentState }[]>;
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
  /** Where one is shown from, or saved from. */
  url: (id: string, name: string, options?: { save?: boolean }) => string;
}

export const loomAttachments: AttachmentServer = {
  states: (ids) => client.attachment.states({ ids }),
  begin: (id, size) => client.attachment.begin({ id, size }),
  async send(id, size, at, part) {
    const response = await fetch(attachmentPartUrl(id, { size, at }), {
      method: "POST",
      body: part,
    });
    // 409: it has another number of them, and says how many.
    if (!response.ok && response.status !== 409) {
      throw Object.assign(new Error(await response.text()), { status: response.status });
    }
    return attachmentArrival.parse(await response.json());
  },
  fetchPicture: async (address) => (await client.attachment.fetchPicture({ address })).picture,
  url: attachmentUrl,
};

export const AttachmentServerContext = createContext(loomAttachments);
