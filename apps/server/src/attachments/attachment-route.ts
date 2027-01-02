// Attachments over plain HTTP: `GET /attachments/<id>/<name>` serves one, and
// `POST /attachments/<id>?size=&at=` takes a part of one. The guards in front of every
// route have already checked the Host, the Origin and who is signed in.

import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import {
  attachmentId,
  attachmentRoute,
  attachmentServedAs,
  maxAttachmentPartBytes,
} from "@loom/contract";
import { t } from "@loom/language";
import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import { wireError } from "../domain-errors.ts";
import type { GuardEnv } from "../guards.ts";
import { CutOffError, type Attachments } from "./attachments.ts";
import type { Reader } from "../databases/database-table.ts";
import { forThePerson } from "../settings/for-the-person.ts";

/**
 * The response's own policy: opened on its own, it runs nothing, asks nobody for
 * anything and has no origin, so nothing in it is signed in to Loom.
 */
export const attachmentPolicy =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox";

const part = z.object({
  size: z.coerce.number().int().nonnegative(),
  at: z.coerce.number().int().nonnegative(),
});

export function attachmentRoutes(app: Hono<GuardEnv>, attachments: Attachments, db: Reader): void {
  app.get(`${attachmentRoute}/:id/:name`, (c) =>
    serve(c, c.get("caller")?.forPictures?.copy?.attachments ?? attachments, db),
  );
  app.post(`${attachmentRoute}/:id`, (c) => take(c, attachments, db));
}

async function serve(c: Context<GuardEnv>, attachments: Attachments, db: Reader) {
  const { id, name } = c.req.param() as { id: string; name: string };
  if (!attachmentId.safeParse(id).success)
    return c.text(
      forThePerson(db, () => t("server.attachments.none")),
      404,
    );
  const found = await attachments.open(id);
  if (!found)
    return c.text(
      forThePerson(db, () => t("server.attachments.missing")),
      404,
    );
  const { type, opens } = attachmentServedAs(name);
  const shows = opens && c.req.query("save") === undefined;
  c.header("Content-Security-Policy", attachmentPolicy);
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  // It never changes, but it is asked for each time, so that one that went missing is noticed.
  c.header("Cache-Control", "private, no-cache");
  c.header("ETag", `"${id}"`);
  c.header("Content-Type", type);
  c.header("Content-Disposition", `${shows ? "inline" : "attachment"}; ${savedAs(name)}`);
  if (c.req.header("if-none-match") === `"${id}"`) return c.body(null, 304);
  // A video is asked for in parts: Safari plays none without them, and nobody could skip in it.
  c.header("Accept-Ranges", "bytes");
  const asked = partAsked(c, id, found.size);
  if (asked === "none") {
    c.header("Content-Range", `bytes */${found.size}`);
    return c.body(null, 416);
  }
  const { from, to } = asked ?? { from: 0, to: found.size - 1 };
  if (asked) {
    c.status(206);
    c.header("Content-Range", `bytes ${from}-${to}/${found.size}`);
  }
  c.header("Content-Length", String(to - from + 1));
  if (c.req.method === "HEAD" || found.size === 0) return c.body(null);
  const bytes = createReadStream(found.path, { start: from, end: to });
  return c.body(Readable.toWeb(bytes) as ReadableStream<Uint8Array>);
}

/**
 * The one part that is asked for, from its first byte to its last (RFC 9110); null for all
 * of it, also where several are asked for, and "none" for one behind its end.
 */
function partAsked(
  c: Context<GuardEnv>,
  id: string,
  size: number,
): { from: number; to: number } | "none" | null {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "") ?? [];
  if (first === undefined || last === undefined || (first === "" && last === "")) return null;
  // One that goes on with another file's part takes all of this one.
  const since = c.req.header("if-range");
  if (since !== undefined && since !== `"${id}"`) return null;
  const from = first === "" ? Math.max(0, size - Number(last)) : Number(first);
  const to = first === "" || last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (first !== "" && last !== "" && Number(last) < from) return null;
  return from > to ? "none" : { from, to };
}

/** Its name for a file that is saved, whatever letters it has (RFC 6266). */
export function savedAs(name: string): string {
  const escaped = encodeURIComponent(name).replace(
    /['()*]/g,
    (sign) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `filename*=UTF-8''${escaped}`;
}

async function take(c: Context<GuardEnv>, attachments: Attachments, db: Reader) {
  const id = c.req.param("id")!;
  const asked = part.safeParse(c.req.query());
  if (!attachmentId.safeParse(id).success || !asked.success) {
    return c.text("Name an Attachment, its size, and where this part of it starts.", 400);
  }
  // A part says how long it is, so what is refused can be read to its end below.
  if (!(Number(c.req.header("content-length") ?? NaN) <= maxAttachmentPartBytes)) {
    return c.text("A part has a length, and is at most 4 MB.", 413);
  }
  const chunks = chunksOf(c);
  try {
    const { took, arrival } = await attachments.take(id, {
      ...asked.data,
      bytes: { [Symbol.asyncIterator]: () => ({ next: () => nextOf(chunks) }) },
    });
    if (!took) await readToEnd(chunks);
    return c.json(arrival, took ? 200 : 409);
  } catch (error) {
    // Nobody is there to hear of it. What came so far stays, and the next try goes on from it.
    if (c.req.raw.signal.aborted) return c.body(null, 400);
    if (error instanceof CutOffError) return c.text(error.message, 408);
    await readToEnd(chunks);
    const wire = wireError(error, db);
    if (!wire) throw error;
    return c.text(wire.message, wire.status as ContentfulStatusCode);
  }
}

type Chunks = AsyncIterator<Uint8Array> | undefined;

/** What a request brings, a piece at a time. */
export const chunksOf = (c: Context<GuardEnv>): Chunks =>
  (c.req.raw.body as AsyncIterable<Uint8Array> | null)?.[Symbol.asyncIterator]();

export const nextOf = async (chunks: Chunks): Promise<IteratorResult<Uint8Array>> =>
  (await chunks?.next()) ?? { done: true, value: undefined };

/** An answer before the end of the request would cut the connection, and never arrive. */
export async function readToEnd(chunks: Chunks): Promise<void> {
  try {
    while (!(await nextOf(chunks)).done);
  } catch {
    // It was cut off.
  }
}
