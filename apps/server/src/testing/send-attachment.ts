// Test helper: sends an Attachment as a window does, a part at a time, and puts it
// into a Page.

import { createHash } from "node:crypto";
import { attachmentPartUrl, type AttachmentArrival } from "@loom/contract";
import type { SpawnedServer } from "./spawn-server.ts";
import type { WsClient } from "./ws-client.ts";

export const idOf = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

/** Sends the bytes from `at` on as one part. */
export function sendPart(
  server: Pick<SpawnedServer, "origin" | "cookie">,
  id: string,
  { size, at, bytes }: { size: number; at: number; bytes: Uint8Array },
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(`${server.origin}${attachmentPartUrl(id, { size, at })}`, {
    method: "POST",
    headers: { cookie: server.cookie, origin: server.origin, ...headers },
    body: new Uint8Array(bytes),
  });
}

/** Sends all of one in parts of `each` bytes, and answers with its id. */
export async function send(
  server: Pick<SpawnedServer, "origin" | "cookie">,
  { client }: WsClient,
  content: Uint8Array | string,
  each = 1024 * 1024,
): Promise<string> {
  const bytes = Buffer.from(content);
  const id = idOf(bytes);
  let arrival: AttachmentArrival = await client.attachment.begin({ id, size: bytes.length });
  while (!arrival.here) {
    const at = arrival.have;
    const part = { size: bytes.length, at, bytes: bytes.subarray(at, at + each) };
    const response = await sendPart(server, id, part);
    if (!response.ok) throw new Error(await response.text());
    arrival = (await response.json()) as AttachmentArrival;
  }
  return id;
}

export const picture = (id: string, name: string, caption = "") => ({
  type: "picture",
  attrs: { id, name, size: 3, width: 4, height: 3, shown: "full", caption },
});
export const file = (id: string, name: string) => ({ type: "file", attrs: { id, name, size: 3 } });

/** Changes a Page's text, as it is now: puts blocks on top of it, after removing the first `without`. */
export async function change(
  { client }: WsClient,
  pageId: string,
  blocks: readonly object[],
  without = 0,
): Promise<void> {
  for await (const event of await client.page.subscribe({ pageId })) {
    if (event.type !== "snapshot") continue;
    const { version } = event.data;
    const slice = blocks.length > 0 ? { slice: { content: [...blocks] } } : {};
    const steps = [{ stepType: "replace", from: 0, to: without, ...slice }];
    const { accepted } = await client.page.write({ pageId, client: "a window", version, steps });
    if (!accepted) throw new Error("Someone else wrote on the Page");
    return;
  }
}
