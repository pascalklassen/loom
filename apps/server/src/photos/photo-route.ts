// `GET /photos/<id>`: the small picture of a photo that a search found, asked of Pexels by
// Loom, as a window asks no other site for anything.

import { photoId, photoRoute } from "@loom/contract";
import type { Hono } from "hono";
import { attachmentPolicy } from "../attachments/attachment-route.ts";
import type { GuardEnv } from "../guards.ts";
import type { Photos } from "./photos.ts";

export function photoRoutes(app: Hono<GuardEnv>, photos: Pick<Photos, "small">): void {
  app.get(`${photoRoute}/:id`, async (c) => {
    const id = photoId.safeParse(Number(c.req.param("id")));
    const picture = id.success ? await photos.small(id.data, c.req.raw.signal) : null;
    if (!picture) return c.body(null, 404);
    c.header("Content-Security-Policy", attachmentPolicy);
    c.header("Cross-Origin-Resource-Policy", "same-origin");
    c.header("Cache-Control", "private, max-age=86400");
    c.header("Content-Type", picture.type);
    return c.body(new Uint8Array(picture.bytes));
  });
}
