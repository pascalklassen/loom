// Copies of the pictures and files in a chat's messages, for an agent that opens files
// by their path. The Attachments themselves are closed to every agent, since they are
// those of all Projects (docs/adr/0007-agents-see-one-project.md). A Session's copies
// lie in a folder of its own while its agent runs, and go with it. They are made again
// at the same paths when it resumes, as the conversation goes on naming them; what is
// left by a crash goes when Loom starts.

import { rmSync } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { MessageAttachment } from "@loom/contract";
import type { Attachments } from "../attachments/attachments.ts";
import { copyFileAtomic } from "../atomic-file.ts";

export class AgentCopies {
  readonly #dir: string;
  readonly #attachments: Pick<Attachments, "open">;
  /** What is being done to a Session's folder: what comes next waits. */
  readonly #turns = new Map<string, Promise<unknown>>();

  /** `dir` is Loom's alone, and is emptied now. */
  constructor(dir: string, attachments: Pick<Attachments, "open">) {
    this.#dir = dir;
    this.#attachments = attachments;
    rmSync(dir, { recursive: true, force: true });
  }

  folderOf(sessionId: string): string {
    return join(this.#dir, sessionId);
  }

  /** Where a Session's copy lies, whether it is there now or not. */
  pathOf(sessionId: string, { id, name }: MessageAttachment): string {
    return join(this.folderOf(sessionId), id.slice(0, 16), asFileName(name));
  }

  /** Makes those that aren't there. One that is missing in Loom has none. */
  make(sessionId: string, attachments: readonly MessageAttachment[]): Promise<void> {
    return this.#inTurn(sessionId, async () => {
      for (const each of attachments) {
        const path = this.pathOf(sessionId, each);
        if (await stat(path).catch(() => null)) continue;
        const found = await this.#attachments.open(each.id);
        if (!found) continue;
        await mkdir(dirname(path), { recursive: true });
        await copyFileAtomic(found.path, path, async () => {});
      }
    });
  }

  /** The Session's agent is gone. */
  remove(sessionId: string): Promise<void> {
    return this.#inTurn(sessionId, () =>
      rm(this.folderOf(sessionId), { recursive: true, force: true, maxRetries: 3 }).catch(
        (error: unknown) => console.error("[sessions] An agent's copies can't be removed:", error),
      ),
    );
  }

  #inTurn(sessionId: string, task: () => Promise<void>): Promise<void> {
    const run = (this.#turns.get(sessionId) ?? Promise.resolve()).then(task, task);
    this.#turns.set(sessionId, run);
    const over = () => {
      if (this.#turns.get(sessionId) === run) this.#turns.delete(sessionId);
    };
    run.then(over, over);
    return run;
  }
}

/** Its name, as every system takes it, and as a message can name it. */
function asFileName(name: string): string {
  // Characters Windows refuses in a name become underscores.
  const safe = [...name].map((sign) => (sign < " " || '<>:"|?*/\\'.includes(sign) ? "_" : sign));
  // Nor does it take a dot or a space at the end.
  return safe.join("").replace(/[. ]+$/, "_") || "file";
}
