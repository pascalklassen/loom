import type { DatabaseDelta, DatabaseSnapshot } from "@loom/contract";
import type { Database } from "../db/database.ts";
import { LiveStream } from "../live-stream.ts";

export class Databases {
  constructor(_db: Database) {}
  follow(_databaseId: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    return new LiveStream<DatabaseSnapshot, DatabaseDelta>({
      snapshot: () => {
        throw new Error("Not built yet");
      },
    }).follow(resumeFrom, signal);
  }
}
