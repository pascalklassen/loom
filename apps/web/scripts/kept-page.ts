// The service worker that keeps the Quick note's page on a phone, made from what the build
// wrote: its code, after the list of the files it keeps. A file that changes makes another
// list, so another worker, and the page is replaced.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const code = join(import.meta.dirname, "..", "src", "quick-note", "phone", "worker.js");

const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes);

/** `files` holds each one's content by the address the page asks for it at. */
export function keptPageWorker(files: ReadonlyMap<string, Uint8Array>): string {
  const worker = readFileSync(code, "utf8");
  const list = [...files]
    .map(([path, bytes]) => [path, `sha256-${sha256(bytes).digest("base64")}`] as const)
    .toSorted(([a], [b]) => (a < b ? -1 : 1));
  // Its code counts too: a cache belongs to one worker alone.
  const version = sha256(JSON.stringify(list) + worker)
    .digest("hex")
    .slice(0, 16);
  return `const kept = ${JSON.stringify({ version, files: Object.fromEntries(list) }, null, 2)};\n\n${worker}`;
}
