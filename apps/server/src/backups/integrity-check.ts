// SQLite's own check of a whole database file. It takes seconds for a big one,
// and `node:sqlite` has the thread it is called on wait, so it runs on one of its
// own: the server goes on answering meanwhile.

import { once } from "node:events";
import { Worker } from "node:worker_threads";

/** What the thread runs. As text, since the built server is a single file. */
const script = `
  const { parentPort, workerData } = require("node:worker_threads");
  const { DatabaseSync } = require("node:sqlite");
  const { file, isUrl } = workerData;
  try {
    const db = new DatabaseSync(isUrl ? new URL(file) : file, { readOnly: true });
    try {
      const rows = db.prepare("PRAGMA integrity_check").all();
      parentPort.postMessage({ found: rows.map((row) => row.integrity_check) });
    } finally {
      db.close();
    }
  } catch ({ message, code, errcode }) {
    parentPort.postMessage({ failed: { message, code, errcode } });
  }
`;

type Answer =
  | { found: string[] }
  // An error keeps only its message on the way from another thread.
  | { failed: { message: string; code?: string; errcode?: number } };

/**
 * What is wrong with the database at `file`, or null. Throws what SQLite says
 * when it can't read it at all.
 */
export async function integrityProblem(file: string | URL): Promise<string | null> {
  const isUrl = file instanceof URL;
  const workerData = { file: isUrl ? file.href : file, isUrl };
  const worker = new Worker(script, { eval: true, workerData });
  // An error in the thread itself rejects this.
  const [answer] = (await once(worker, "message")) as [Answer];
  await worker.terminate();
  if ("failed" in answer) {
    const { message, ...codes } = answer.failed;
    throw Object.assign(new Error(message), codes);
  }
  const { found } = answer;
  return found[0] === "ok" ? null : found.join("; ");
}
