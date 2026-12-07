import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openStores, type Stores } from "../db/stores.ts";
import { TranscriptStore } from "./transcript-store.ts";

let dataDir: string;
let stores: Stores;
let store: TranscriptStore;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-transcripts-"));
  stores = openStores(dataDir);
  store = new TranscriptStore(stores.db, { flushMs: 10_000 });
});
afterEach(() => {
  store.close();
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const delta = (text: string) =>
  ({ type: "text-delta", blockId: "m1:0", kind: "text", text }) as const;

test("entries are numbered per Session, in order", () => {
  expect(store.append("a", { type: "user-message", text: "hi" }, 1).seq).toBe(1);
  expect(store.append("b", { type: "user-message", text: "yo" }, 1).seq).toBe(1);
  expect(store.append("a", { type: "turn-started" }, 2).seq).toBe(2);
  expect(store.read("a").map((entry) => entry.event.type)).toEqual([
    "user-message",
    "turn-started",
  ]);
});

test("a block still streaming reads as one entry holding all its text, at its first delta's place", () => {
  store.append("a", { type: "user-message", text: "hi" }, 1);
  store.append("a", delta("Hel"), 2);
  store.append("a", { type: "tool-call", toolCallId: "t1", name: "Read", input: {} }, 3);
  store.append("a", delta("lo"), 4);
  expect(store.read("a")).toEqual([
    { seq: 1, at: 1, event: { type: "user-message", text: "hi" } },
    { seq: 2, at: 2, event: delta("Hello") },
    { seq: 3, at: 3, event: { type: "tool-call", toolCallId: "t1", name: "Read", input: {} } },
  ]);
});

test("a block's final text replaces its deltas on disk", () => {
  store.append("a", delta("Hel"), 1);
  store.flush();
  store.append("a", delta("lo"), 2);
  store.append("a", { type: "text", blockId: "m1:0", kind: "text", text: "Hello" }, 3);
  store.flush();
  const rows = stores.db.all<{ type: string }>(
    "SELECT type FROM transcript_entries WHERE session_id = 'a' ORDER BY seq",
  );
  expect(rows.map((row) => row.type)).toEqual(["text"]);
  expect(store.read("a")).toEqual([
    { seq: 3, at: 3, event: { type: "text", blockId: "m1:0", kind: "text", text: "Hello" } },
  ]);
});

test("numbering carries on after a restart", () => {
  store.append("a", { type: "user-message", text: "one" }, 1);
  store.close();
  const reopened = new TranscriptStore(stores.db);
  expect(reopened.append("a", { type: "user-message", text: "two" }, 2).seq).toBe(2);
  reopened.close();
});

test("an entry this build can't read is left out", () => {
  store.append("a", { type: "user-message", text: "hi" }, 1);
  store.flush();
  stores.db.write((tx) =>
    tx.run(
      "INSERT INTO transcript_entries (session_id, seq, at, type, block_id, event) VALUES ('a', 2, 2, 'from-the-future', NULL, '{\"type\":\"from-the-future\"}')",
    ),
  );
  expect(store.read("a").map((entry) => entry.seq)).toEqual([1]);
});
