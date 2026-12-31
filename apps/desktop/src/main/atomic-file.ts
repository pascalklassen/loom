// How the desktop shell writes a file: to a temp file beside it, renamed over
// it once it is on the disk, so a crash leaves the old file or the new one.
// The server has its own (apps/server/src/atomic-file.ts), which main can't
// import; the `file-writes` ratchet keeps other writes out.

import { closeSync, fsyncSync, mkdirSync, openSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export function writeFileAtomic(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  const file = openSync(temp, "w");
  try {
    writeFileSync(file, data);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(temp, path);
}
