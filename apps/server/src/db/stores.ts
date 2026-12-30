// The server's two databases in the data folder: `loom.db`, which holds the
// user's work and is never rebuilt, and `cache.db`, which may be deleted at
// any time.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openCacheDatabase } from "./cache-database.ts";
import { openDatabase, readMigrations, type Database, type Migration } from "./database.ts";

export interface Stores {
  db: Database;
  cache: Database;
  close(): void;
}

/** The user's work, in the data folder. */
export const databaseFile = "loom.db";

// From source this is src/db/migrations/. The build copies the files next to
// dist/main.mjs, which is then the importing module, so the same relative
// URL works there. A variable, so the bundler leaves the URL alone.
const migrationsDirName = "migrations/";

/** Loom's own migrations. A new one is `src/db/migrations/YYYYMMDDhhmmss-name.sql`, by the time in UTC. */
export function loomMigrations(): Migration[] {
  return readMigrations(fileURLToPath(new URL(migrationsDirName, import.meta.url)));
}

const cacheVersion = 1;
const cacheSchema = `
  CREATE TABLE cache_entries (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`;

export function openStores(
  dataDir: string,
  migrations: readonly Migration[] = loomMigrations(),
): Stores {
  mkdirSync(dataDir, { recursive: true });
  const db = openDatabase({ path: join(dataDir, databaseFile), migrations });
  let cache: Database;
  try {
    cache = openCacheDatabase({
      path: join(dataDir, "cache.db"),
      version: cacheVersion,
      schema: cacheSchema,
    });
  } catch (error) {
    db.close();
    throw error;
  }
  return {
    db,
    cache,
    close: () => {
      cache.close();
      db.close();
    },
  };
}
