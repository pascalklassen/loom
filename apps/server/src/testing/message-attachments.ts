// Test helper: what goes with messages, for Sessions made without a whole server.

import { statSync } from "node:fs";
import { join } from "node:path";
import { MessageAttachments } from "../sessions/message-attachments.ts";

/** Knows the files at these paths, by their ids. */
export function messagesWith(
  dataDir: string,
  files: Readonly<Record<string, string>> = {},
): MessageAttachments {
  return new MessageAttachments(
    {
      open: async (id) => {
        const path = files[id];
        return path === undefined ? null : { path, size: statSync(path).size };
      },
      begin: async (_id, size) => ({ have: size, here: true }),
      add: async () => {
        throw new Error("This one takes nothing in");
      },
    },
    join(dataDir, "for-agents"),
  );
}

/** A small picture that says it is 1600×1200. */
export const photo = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
photo.writeUInt32BE(1600, 16);
photo.writeUInt32BE(1200, 20);
