import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  maxImageBytes,
  maxPdfBytes,
  type PromptFile,
  type Session,
  type SessionDelta,
  type SessionState,
} from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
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
  projectId = (await projects.add({ path: repo })).id;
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
    emptyFolder: join(dataDir, "no-files"),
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
    complete: () => Promise.reject(new AgentStartError("Claude Code 2.1.1 is too old.")),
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

test("an agent without image prompts is sent no images: the message is refused", async () => {
  const plain = fakeAdapter({ chunkDelayMs: 1 });
  const list = open({
    ...plain,
    definition: {
      ...fakeAgentDefinition,
      capabilities: { ...fakeAgentDefinition.capabilities, imagePrompts: false },
    },
  });
  const created = await list.create({ projectId, text: "hello" });
  await settled(list, created.id, inState("idle"));
  const image = { name: "shot.png", mediaType: "image/png" as const, data: "iVBORw0KGgo=" };
  await expect(list.send(created.id, "look", [image])).rejects.toMatchObject({
    reason: "invalid",
  });
  // Nothing of the refused message reached the Transcript, and no turn started.
  expect(list.get(created.id)?.state).toBe("idle");
});

test("a message takes 20 MB of images and files together, and one with more changes nothing", async () => {
  const list = open();
  const { id } = await projects.add({ name: "House move" });
  const pdf: PromptFile = {
    kind: "pdf",
    name: "lease.pdf",
    data: Buffer.alloc(maxPdfBytes).toString("base64"),
  };
  const image = { name: "map.png", mediaType: "image/png", data: "aGk=" } as const;
  const tooMuch = /takes 20 MB/;
  await expect(
    list.create({ projectId: id, text: "look", images: [image], files: [pdf, pdf] }),
  ).rejects.toThrow(tooMuch);
  expect(list.list()).toEqual([]);

  const made = await list.create({ projectId: id, text: "look", files: [pdf, pdf] });
  const { updatedAt } = await settled(list, made.id, ({ lastTurn }) => lastTurn !== null);
  await expect(list.send(made.id, "look", [image], [pdf, pdf])).rejects.toThrow(tooMuch);
  const data = Buffer.alloc(maxImageBytes).toString("base64");
  const five = Array.from({ length: 5 }, () => ({ ...image, data }));
  await expect(list.send(made.id, "look", five)).rejects.toThrow(tooMuch);
  expect(list.get(made.id)?.updatedAt).toBe(updatedAt);

  // An agent that opens files takes its images as before.
  const withFiles = await list.create({ projectId, text: "look", images: five });
  await settled(list, withFiles.id, ({ lastTurn }) => lastTurn?.verdict === "success");
});

test("a chat whose tools this Loom doesn't know starts no agent, and says why", async () => {
  const start = vi.fn<AgentAdapter["start"]>(fakeAdapter({ chunkDelayMs: 1 }).start);
  const list = open({ ...fakeAdapter(), start });
  const { id } = list.add({ projectId, title: "From a newer Loom" });
  stores.db.write((tx) => tx.run("UPDATE sessions SET tool_set = 'all-projects' WHERE id = ?", id));
  const { lastTurn } = await list.send(id, "shell echo hi");
  expect(lastTurn).toMatchObject({
    verdict: "failure",
    error:
      "This chat is from a newer Loom, and this one can't tell which tools it has. Update Loom to go on with it.",
  });
  expect(start).not.toHaveBeenCalled();
});

test("titles are the first line, shortened at a word", () => {
  expect(titleFrom("  Fix the login bug\nDetails…")).toBe("Fix the login bug");
  expect(titleFrom("x".repeat(100))).toHaveLength(80);
  // The owner's second workspace, whose title was cut to "…, unlike th…".
  const long =
    "In docs/todo/README.md, phase 6's status starts with a bold **done**, unlike the other rows. Make it read like them.";
  expect(titleFrom(long)).toBe(
    "In docs/todo/README.md, phase 6's status starts with a bold **done**, unlike…",
  );
});

/** The id of the Session's open Waiting point, once there is one. */
async function openWaitingId(id: string): Promise<string> {
  for (let tries = 0; tries < 400; tries++) {
    const row = stores.db.get<{ id: string }>(
      "SELECT id FROM waiting_points WHERE session_id = ? AND state = 'open'",
      id,
    );
    if (row) return row.id;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("No Waiting point opened.");
}

const allow = { kind: "option", optionId: "allow" } as const;

test("the first answer to a Waiting point wins, and a second is refused", async () => {
  const list = open();
  const created = await list.create({ projectId, text: "approve" });
  const waitingId = await openWaitingId(created.id);

  await list.answer(created.id, waitingId, allow, "browser");
  await expect(list.answer(created.id, waitingId, allow, "desktop")).rejects.toMatchObject({
    reason: "conflict",
    message: "This was already answered.",
  });
  const done = await settled(list, created.id, (session) => session.lastTurn !== null);
  expect(done.lastTurn?.verdict).toBe("success");

  const iterator = list.follow(created.id, undefined);
  const snapshot = (await iterator.next()).value;
  await iterator.return();
  const events = snapshot?.type === "snapshot" ? snapshot.data.entries.map((e) => e.event) : [];
  expect(events).toContainEqual({
    type: "waiting-answered",
    waitingId,
    answer: allow,
    by: "browser",
  });
  expect(
    stores.db.get("SELECT state, answered_by FROM waiting_points WHERE id = ?", waitingId),
  ).toEqual({ state: "answered", answered_by: "browser" });
});

test("an answer that doesn't fit is refused, and the point stays open", async () => {
  const list = open();
  const created = await list.create({ projectId, text: "approve" });
  const waitingId = await openWaitingId(created.id);
  await expect(
    list.answer(created.id, waitingId, { kind: "answers", answers: { a: "b" } }, "desktop"),
  ).rejects.toMatchObject({ reason: "invalid" });
  await list.answer(created.id, waitingId, allow, "desktop");
  await settled(list, created.id, (session) => session.lastTurn !== null);
});

test("full access still waits for the person's answer to a question", async () => {
  const list = open();
  const created = await list.create({ projectId, text: "ask", permissionMode: "full-access" });
  await settled(list, created.id, inState("needs-you"));
  const waitingId = await openWaitingId(created.id);
  await list.answer(
    created.id,
    waitingId,
    { kind: "answers", answers: { "Which fruit do you prefer?": "Pear" } },
    "desktop",
  );
  const done = await settled(list, created.id, (session) => session.lastTurn !== null);
  expect(done.lastTurn?.verdict).toBe("success");
});

test("nothing times out: a Session waits on its Waiting point past the idle close", async () => {
  const list = open(fakeAdapter({ chunkDelayMs: 1 }), 20);
  const created = await list.create({ projectId, text: "approve" });
  const waitingId = await openWaitingId(created.id);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(list.get(created.id)?.state).toBe("needs-you");
  await list.answer(created.id, waitingId, allow, "desktop");
  const done = await settled(list, created.id, (session) => session.lastTurn !== null);
  expect(done.lastTurn?.verdict).toBe("success");
});

test("Allow for this Session outlasts the idle close, and ends when Loom restarts", async () => {
  const list = open(fakeAdapter({ chunkDelayMs: 1 }), 20);
  const created = await list.create({ projectId, text: "mcp" });
  await list.answer(
    created.id,
    await openWaitingId(created.id),
    { kind: "option", optionId: "allow-always" },
    "desktop",
  );
  await settled(list, created.id, (session) => session.lastTurn !== null);

  // The agent's process ends while the Session is idle; the next message resumes it.
  const entries = async (from: Sessions) => {
    const iterator = from.follow(created.id, undefined);
    const snapshot = (await iterator.next()).value;
    await iterator.return();
    return snapshot?.type === "snapshot" ? snapshot.data.entries.map((entry) => entry.event) : [];
  };
  await expect
    .poll(async () => (await entries(list)).some((event) => event.type === "ended"))
    .toBe(true);
  await list.send(created.id, "mcp");
  await expect
    .poll(async () => (await entries(list)).filter((event) => event.type === "turn-ended").length)
    .toBe(2);
  expect((await entries(list)).filter((event) => event.type === "waiting")).toHaveLength(1);
  await list.close();
  sessions = undefined;

  const restarted = open();
  await restarted.send(created.id, "mcp");
  await settled(restarted, created.id, inState("needs-you"));
});

test("a Waiting point left open by a restart is withdrawn and can't be answered", async () => {
  const list = open();
  const created = await list.create({ projectId, text: "approve" });
  const waitingId = await openWaitingId(created.id);
  // A server that died: nothing closed, the point still open in the database.
  // Let its last buffered entries reach the table; then it writes no more.
  await new Promise((resolve) => setTimeout(resolve, 50));
  sessions = undefined;
  const restarted = open();
  expect(restarted.get(created.id)?.state).toBe("interrupted");
  await expect(restarted.answer(created.id, waitingId, allow, "desktop")).rejects.toMatchObject({
    reason: "conflict",
    message: "This is no longer waiting.",
  });
  const iterator = restarted.follow(created.id, undefined);
  const snapshot = (await iterator.next()).value;
  await iterator.return();
  const events = snapshot?.type === "snapshot" ? snapshot.data.entries.map((e) => e.event) : [];
  expect(events).toContainEqual({ type: "waiting-withdrawn", waitingId, reason: "process-ended" });
});
