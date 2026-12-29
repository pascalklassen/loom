// Where files dropped on a message in a browser were kept before messages had
// Attachments (sessions/message-attachments.ts): each in a folder of its own under its
// own name, for the agent to read by that path. Nothing is added any more, and nothing
// is removed: a conversation may still name one by its path. As Loom starts, the
// message each came with gets it as an Attachment too, so that it shows there and is
// in the backups.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, normalize } from "node:path";
import type { MessageAttachment, SentAttachment } from "@loom/contract";
import type { Attachments } from "../attachments/attachments.ts";
import type { Database } from "../db/database.ts";

export class Uploads {
  readonly #dir: string;

  /** Those in `uploads/` of Loom's data folder. */
  constructor(dataDir: string) {
    this.#dir = join(dataDir, "uploads");
  }

  /** Whether a path is that of a file kept here, whatever has become of it. */
  has(path: string): boolean {
    return isAbsolute(path) && dirname(dirname(normalize(path))) === normalize(this.#dir);
  }

  /** Gives each message its files as Attachments, once. The files stay where they are. */
  async adopt(
    db: Database,
    attachments: Pick<Attachments, "add">,
    describe: (named: readonly MessageAttachment[]) => Promise<SentAttachment[]>,
  ): Promise<void> {
    if (db.mode !== "current" || !(await stat(this.#dir).catch(() => null))) return;
    const rows = db.all<{ session_id: string; seq: number; text: string }>(
      `SELECT session_id, seq, event ->> 'text' AS text FROM transcript_entries
       WHERE type = 'user-message' AND instr(event, 'uploads') > 0
         AND event -> 'attachments' IS NULL`,
    );
    for (const { session_id: sessionId, seq, text } of rows) {
      const named: MessageAttachment[] = [];
      for (const path of mentionedIn(text).filter((each) => this.has(each))) {
        if (!(await stat(path).catch(() => null))?.isFile()) continue;
        const name = basename(path);
        const { id } = await attachments.add(name, createReadStream(path));
        named.push({ id, name });
      }
      if (named.length === 0) continue;
      const sent = JSON.stringify(await describe(named));
      db.write((tx) =>
        tx.run(
          `UPDATE transcript_entries SET event = json_set(event, '$.attachments', json(?))
           WHERE session_id = ? AND seq = ?`,
          sent,
          sessionId,
          seq,
        ),
      );
    }
  }
}

/** The files a message names, each at the start of a line (`fileMention`). */
const mentionedIn = (text: string): string[] =>
  [...text.matchAll(/^@(?:"([^"\n]+)"|(\S+))/gm)].map(([, quoted, bare]) => (quoted ?? bare)!);
