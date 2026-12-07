// Sessions over the wire, against the real server running the fake agent. A
// Chat counts "1 2 3 …" until stopped, so a gap or a repeat in what a client
// pieces together shows in the numbers.

import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { dirname } from "node:path";
import {
  resumeToken,
  type LiveEvent,
  type SessionDelta,
  type SessionSnapshot,
  type TranscriptEntry,
} from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let repo: string;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  repo = await makeRepo("counting");
});
afterAll(async () => {
  await server?.stop();
  if (repo) rmSync(dirname(repo), { recursive: true, force: true });
});

/** What a client shows: each block's text, folded from entries as they come. */
class Reader {
  readonly blocks = new Map<string, string>();
  readonly seen = new Set<number>();
  stream = "";
  seq = 0;

  apply(event: LiveEvent<SessionSnapshot, SessionDelta>): void {
    this.stream = event.stream;
    this.seq = event.seq;
    if (event.type === "snapshot") {
      this.blocks.clear();
      this.seen.clear();
      for (const entry of event.data.entries) this.#entry(entry);
    } else if (event.data.type === "entry") {
      this.#entry(event.data.entry);
    }
  }

  #entry(entry: TranscriptEntry): void {
    // No entry may arrive twice.
    assert.ok(!this.seen.has(entry.seq), `entry ${entry.seq} arrived twice`);
    this.seen.add(entry.seq);
    const { event } = entry;
    if (event.type === "text-delta") {
      this.blocks.set(event.blockId, (this.blocks.get(event.blockId) ?? "") + event.text);
    } else if (event.type === "text") {
      this.blocks.set(event.blockId, event.text);
    }
  }

  /** The counted numbers, which must run 1, 2, 3 … with nothing missing or doubled. */
  count(): number {
    const text = [...this.blocks.values()].join("");
    const numbers = text.trim().split(/\s+/).filter(Boolean).map(Number);
    assert.deepEqual(
      numbers,
      numbers.map((_, index) => index + 1),
    );
    return numbers.length;
  }
}

/** The next event; the stream must not end. */
async function next<T>(events: AsyncIterator<T>): Promise<T> {
  const result = await events.next();
  if (result.done) throw new Error("the stream ended");
  return result.value;
}

async function readUntil(
  events: AsyncIterator<LiveEvent<SessionSnapshot, SessionDelta>>,
  reader: Reader,
  count: number,
): Promise<void> {
  while (reader.count() < count) reader.apply(await next(events));
}

test("a reload mid-stream shows the whole Transcript, with no gap and no repeat", async () => {
  const actor = await connectClient(server);
  const project = await actor.client.project.add({ path: repo });
  const session = await actor.client.session.create({ projectId: project.id, text: "hang on" });

  // The first page load, which follows the Chat for a while.
  const first = await connectClient(server);
  const firstEvents = await first.client.session.subscribe({ sessionId: session.id });
  const before = new Reader();
  await readUntil(firstEvents, before, 30);
  await firstEvents.return?.();
  first.close();

  // A reload: a new connection with no resume token gets a snapshot that
  // holds everything streamed so far, then carries on from it.
  const reload = await connectClient(server);
  const reloadEvents = await reload.client.session.subscribe({ sessionId: session.id });
  const after = new Reader();
  const snapshot = await next(reloadEvents);
  expect(snapshot.type).toBe("snapshot");
  after.apply(snapshot);
  expect(after.count()).toBeGreaterThanOrEqual(30);
  await readUntil(reloadEvents, after, after.count() + 40);
  await reloadEvents.return?.();

  // A reconnect with the last token replays exactly the deltas it missed.
  const resumed = await reload.client.session.subscribe(
    { sessionId: session.id },
    { lastEventId: resumeToken(after.stream, after.seq) },
  );
  const firstResumed = await next(resumed);
  expect(firstResumed.type).toBe("delta");
  expect(firstResumed.seq).toBe(after.seq + 1);
  after.apply(firstResumed);
  await readUntil(resumed, after, after.count() + 20);
  await resumed.return?.();
  reload.close();

  const stopped = await actor.client.session.stop({ sessionId: session.id });
  expect(stopped.state).toBe("idle");
  expect(stopped.lastTurn?.verdict).toBe("cancelled");
  actor.close();
});

test("the Session list follows a Chat's state", async () => {
  const actor = await connectClient(server);
  const projects = await actor.client.project.list();
  const snapshot = await next(projects);
  await projects.return?.();
  const projectId = snapshot.type === "snapshot" ? snapshot.data[0]?.id : undefined;
  expect(projectId).toBeDefined();

  const list = await actor.client.session.list();
  await list.next();
  const created = await actor.client.session.create({ projectId: projectId!, text: "approve" });
  const states: string[] = [];
  while (!states.includes("needs-you")) {
    const event = await next(list);
    if (event.type === "delta" && event.data.type === "upsert") {
      const item = event.data.item;
      if (item.id === created.id) states.push(item.state);
    }
  }
  expect(states).toContain("needs-you");
  await list.return?.();
  await actor.client.session.stop({ sessionId: created.id });
  actor.close();
});

test("a Session that isn't there is NOT_FOUND", async () => {
  const actor = await connectClient(server);
  await expect(
    actor.client.session.send({ sessionId: "00000000-0000-4000-8000-000000000000", text: "hi" }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  actor.close();
});

test("the first answer wins across clients, and a second is refused with CONFLICT", async () => {
  const desktop = await connectClient(server);
  const browser = await connectClient(server);
  const projectEvents = await desktop.client.project.list();
  const projects = await next(projectEvents);
  await projectEvents.return?.();
  const projectId = projects.type === "snapshot" ? projects.data[0]!.id : "";
  const session = await desktop.client.session.create({ projectId, text: "approve the write" });

  // The desktop follows the Chat until its Waiting point opens.
  const events = await desktop.client.session.subscribe({ sessionId: session.id });
  let waitingId: string | undefined;
  while (!waitingId) {
    const event = await next(events);
    const entries =
      event.type === "snapshot"
        ? event.data.entries
        : event.data.type === "entry"
          ? [event.data.entry]
          : [];
    for (const { event: transcriptEvent } of entries) {
      if (transcriptEvent.type === "waiting") waitingId = transcriptEvent.waitingPoint.id;
    }
  }

  const allow = { kind: "option", optionId: "allow" } as const;
  await browser.client.session.answer({
    sessionId: session.id,
    waitingId,
    answer: allow,
    client: "browser",
  });
  // The desktop's stream carries the browser's answer.
  for (;;) {
    const event = await next(events);
    if (event.type !== "delta" || event.data.type !== "entry") continue;
    const answered = event.data.entry.event;
    if (answered.type !== "waiting-answered") continue;
    expect(answered).toEqual({ type: "waiting-answered", waitingId, answer: allow, by: "browser" });
    break;
  }
  await expect(
    desktop.client.session.answer({
      sessionId: session.id,
      waitingId,
      answer: allow,
      client: "desktop",
    }),
  ).rejects.toMatchObject({ code: "CONFLICT", message: "This was already answered." });
  await events.return?.();
  desktop.close();
  browser.close();
});
