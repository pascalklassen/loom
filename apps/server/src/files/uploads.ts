// Files a browser uploads from the person's computer: a file dropped on the
// composer has no path the server can read, so its bytes come over the wire and
// are kept here, each in a folder of its own under its own name, for the agent
// to read by that path. The desktop window sends the dropped file's path
// instead.

import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize } from "node:path";
import type { FileUploaded } from "@loom/contract";
import { writeFileAtomic } from "../atomic-file.ts";

export class Uploads {
  readonly #dir: string;

  /** Keeps uploads in `uploads/` of Loom's data folder. */
  constructor(dataDir: string) {
    this.#dir = join(dataDir, "uploads");
  }

  /** Whether a path is that of a file kept here, whatever has become of it. */
  has(path: string): boolean {
    return isAbsolute(path) && dirname(dirname(normalize(path))) === normalize(this.#dir);
  }

  /** Keeps the bytes under `name` (already checked to have no folders in it); answers where. */
  async keep(name: string, bytes: Uint8Array): Promise<FileUploaded> {
    const folder = join(this.#dir, randomUUID());
    await mkdir(folder, { recursive: true });
    // Characters Windows refuses in a name become underscores.
    const safe = [...name].map((char) => (char < " " || '<>:"|?*'.includes(char) ? "_" : char));
    const path = join(folder, safe.join(""));
    await writeFileAtomic(path, bytes);
    return { path };
  }
}
