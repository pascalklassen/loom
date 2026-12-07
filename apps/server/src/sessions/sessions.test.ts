import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Session, SessionDelta, SessionState } from "@loom/contract";
import { afterEach, beforeEach, expect, test } from "vitest";
import { AgentStartError, type AgentAdapter } from "../agents/agent.ts";
import { fakeAdapter, fakeAgentDefinition } from "../agents/fake/fake-adapter.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { Projects } from "../projects/projects.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { SessionError, Sessions, titleFrom } from "./sessions.ts";

let dataDir: string;
let repoDir: string;
let stores: Stores;
let projects: Projects;
let projectId: string;
let sessions: Sessions | undefined;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-sessions-"));
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
  const repo = await makeRepo("chatty");
  repoDir = dirname(repo);
  projectId = (await projects.add(repo)).id;
});
afterEach(async () => {
  await sessions?.close();
  sessions = undefined;
  stores.close();
  for (const dir of [dataDir, repoDir]) rmSync(dir, { recursive: true, force: true });
});

function open(adapter: AgentAdapter = fakeAdapter({ chunkDelayMs: 1 }), idleCloseMs?: number) {
  sessions = new Sessions({
    db: stores.db,
    projects,
    adapter,
    flushMs: 5,
    ...(idleCloseMs === undefined ? {} : { idleCloseMs }),
  });
  return sessions;
}

/** Resolves once the Session reaches `state` with its turn over. */
async function settled(
  list: Sessions,
  id: string,
  until: (session: Session) => boolean,
): Promise<Session> {
  for (let tries = 0; tries < 400; tries++) {
    const session = list.get(id);
    if (session && until(session)) return session;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Session ${id} never settled: ${JSON.stringify(list.get(id))}`);
}

const inState = (state: SessionState) => (session: Session) => session.state === state;

test("a Chat starts on its first message and ends its turn idle, with a verdict", async () => {
  const list = open();
  const created = await list.create({ projectId, text: "hello there\nmore lines" });
  expect(created).toMatchObject({
    projectId,
    kind: "chat",
    title: "hello there",
    agent: fakeAgentDefinition.id,
    permissionMode: "ask",
  });
  const done = await settled(list, created.id, (session) => session.lastTurn !== null);
  expect(done.state).toBe("idle");
  expect(done.lastTurn).toMatchObject({ verdict: "success" });

  const iterator = list.follow(created.id, undefined);
  const first = await iterator.next();
  await iterator.return();
  expect(first.value?.type).toBe("snapshot");
  if (first.value?.type !== "snapshot") return;
  const events = first.value.data.entries.map((entry) => entry.event);
  expect(events[0]).toEqual({ type: "user-message", text: "hello there\nmore lines" });
  expect(events).toContainEqual(
    expect.objectContaining({ type: "text", text: "You said: hello there\nmore lines" }),
  );
  // Final text replaced the deltas.
  expect(events.some((event) => event.type === "text-delta")).toBe(false);
});

test("a Session waits on a Waiting point as needs-you, apart from its verdict", async () => {
  const list = open();
  const created = await list.create({ projectId, text: "approve" });
  const waiting = await settled(list, created.id, inState("needs-you"));
  expect(waiting.lastTurn).toBeNull();
  await list.stop(created.id);
  const stopped = await settled(list, created.id, inState("idle"));
  expect(stopped.lastTurn).toMatchObject({ verdict: "cancelled" });
});

test("a failed turn leaves the Session idle with a failure verdict", async () => {
  const list = open();
  const created = await list.create({ projectId, text: "fail" });
  const done = await settled(list, created.id, (session) => session.lastTurn !== null);
  expect(done.state).toBe("idle");
  expect(done.lastTurn).toMatchObject({ verdict: "failure", error: expect.any(String) });
});

test("an agent that can't start is reported in the Transcript and the verdict", async () => {
  const broken: AgentAdapter = {
    definition: fakeAgentDefinition,
    start: () => Promise.reject(new AgentStartError("Claude Code 2.1.1 is too old.")),
  };
  const list = open(broken);
  const created = await list.create({ projectId, text: "hello" });
  expect(created.state).toBe("idle");
  expect(created.lastTurn).toMatchObject({
    verdict: "failure",
    error: "Claude Code 2.1.1 is too old.",
  });
});

test("an idle Session closes its agent and resumes it on the next message", async () => {
  const list = open(fakeAdapter({ chunkDelayMs: 1 }), 20);
  const created = await list.create({ projectId, text: "one" });
  await settled(list, created.id, (session) => session.lastTurn !== null);
  const deltas: SessionDelta[] = [];
  const controller = new AbortController();
  const following = (async () => {
    for await (const event of list.follow(created.id, undefined, controller.signal)) {
      if (event.type === "delta") deltas.push(event.data);
    }
  })();
  for (let tries = 0; tries < 200; tries++) {
    if (deltas.some((delta) => delta.type === "entry" && delta.entry.event.type === "ended")) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(deltas).toContainEqual(expect.objectContaining({ type: "entry" }));

  const before = list.get(created.id)!.lastTurn!.at;
  await list.send(created.id, "two");
  const done = await settled(
    list,
    created.id,
    (session) => session.lastTurn!.at >= before && session.state === "idle",
  );
  expect(done.lastTurn?.verdict).toBe("success");
  controller.abort();
  await following;
});

test("a turn cut off by a restart is interrupted, and stop sets it back to idle", async () => {
  const list = open();
  const created = await list.create({ projectId, text: "hang" });
  await settled(list, created.id, inState("working"));
  await list.close();
  sessions = undefined;
  expect(list.get(created.id)).toMatchObject({
    state: "interrupted",
    lastTurn: { verdict: "interrupted" },
  });

  // A server that died without closing leaves `working` behind; the next start reads it as cut off.
  stores.db.write((tx) => tx.run("UPDATE sessions SET state = 'working' WHERE id = ?", created.id));
  const restarted = open();
  expect(restarted.get(created.id)?.state).toBe("interrupted");
  expect((await restarted.stop(created.id)).state).toBe("idle");
});

test("unknown Projects and Sessions are refused", async () => {
  const list = open();
  await expect(list.create({ projectId: "nope", text: "hi" })).rejects.toBeInstanceOf(SessionError);
  await expect(list.send("00000000-0000-4000-8000-000000000000", "hi")).rejects.toBeInstanceOf(
    SessionError,
  );
});

test("titles are the first line, shortened", () => {
  expect(titleFrom("  Fix the login bug\nDetails…")).toBe("Fix the login bug");
  expect(titleFrom("x".repeat(100))).toHaveLength(80);
});
