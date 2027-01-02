// Where a Loom file goes: `POST /imports` with its bytes and nothing else. Answers with what
// is in it, or why it can't be imported. The guards in front of every route have already
// checked who sends it.

import { importRoute } from "@loom/contract";
import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { chunksOf, nextOf, readToEnd } from "../attachments/attachment-route.ts";
import { inWords } from "../backups/backup-error.ts";
import type { Reader } from "../databases/database-table.ts";
import { wireError } from "../domain-errors.ts";
import type { GuardEnv } from "../guards.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import type { PageImports } from "./page-imports.ts";

export function importRoutes(app: Hono<GuardEnv>, imports: PageImports, db: Reader): void {
  app.post(importRoute, async (c) => {
    const chunks = chunksOf(c);
    try {
      return c.json(
        await imports.arrive({ [Symbol.asyncIterator]: () => ({ next: () => nextOf(chunks) }) }),
      );
    } catch (error) {
      // Nobody is there to hear of it.
      if (c.req.raw.signal.aborted) return c.body(null, 400);
      await readToEnd(chunks);
      const wire = wireError(error, db);
      if (wire) return c.text(wire.message, wire.status as ContentfulStatusCode);
      console.error("[import] A file couldn't be taken in:", error);
      return c.text(
        forThePerson(db, () => inWords(error)),
        500,
      );
    }
  });
}
