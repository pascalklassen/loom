// Loom's VAPID key pair (plan step 6.9): made once, kept in the data folder as
// vapid.json, readable by the owner only. Browsers subscribe with its public
// key, so a new pair would silence every subscription; it is never rotated
// on its own.

import type { JsonWebKey } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "../atomic-file.ts";
import { generateVapidKeys, vapidKeysFromJwk, type VapidKeys } from "./web-push.ts";

export const vapidFileName = "vapid.json";

export async function loadVapidKeys(dataDir: string): Promise<VapidKeys> {
  const path = join(dataDir, vapidFileName);
  const stored = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (stored !== null) return vapidKeysFromJwk(JSON.parse(stored) as JsonWebKey);
  const { keys, jwk } = generateVapidKeys();
  await writeFileAtomic(path, JSON.stringify(jwk), { mode: 0o600 });
  return keys;
}
