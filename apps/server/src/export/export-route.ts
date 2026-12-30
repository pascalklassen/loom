// The zip file of an export: `GET /exports/<id>`, which can be fetched once. The guards
// in front of every route have already checked who asks.

import { Readable } from "node:stream";
import { exportRoute } from "@loom/contract";
import { t } from "@loom/language";
import type { Hono } from "hono";
import { savedAs } from "../attachments/attachment-route.ts";
import type { GuardEnv } from "../guards.ts";
import type { Exports } from "./exports.ts";
import type { Reader } from "../databases/database-table.ts";
import { forThePerson } from "../settings/for-the-person.ts";

export function exportRoutes(app: Hono<GuardEnv>, exports: Exports, db: Reader): void {
  app.get(`${exportRoute}/:id`, (c) => {
    const file = exports.send(c.req.param("id"), { peek: c.req.method === "HEAD" });
    if (!file)
      return c.text(
        forThePerson(db, () => t("server.exports.gone")),
        404,
      );
    c.header("Content-Type", "application/zip");
    c.header("Content-Disposition", `attachment; ${savedAs(file.name)}`);
    c.header("Cache-Control", "no-store");
    if (!file.bytes) return c.body(null);
    return c.body(Readable.toWeb(file.bytes) as ReadableStream<Uint8Array>);
  });
}
