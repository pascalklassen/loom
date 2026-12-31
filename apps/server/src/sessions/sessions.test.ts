import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Session, SessionDelta, SessionState } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AgentStartError, type AgentAdapter } from "../agents/agent.ts";
import { fakeAdapter, fakeAgentDefinition } from "../agents/fake/fake-adapter.ts";
import { openStores, type Stores } from "../db/stores.ts";
import { Projects } from "../projects/projects.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { messagesWith, photo } from "../testing/message-attachments.ts";
import type { MessageAttachments } from "./message-attachments.ts";
import { SessionError, Sessions, titleFrom, type SessionsOptions } from "./sessions.ts";

let dataDir: string;
let repoDir: string;
let stores: Stores;
let projects: Projects;
let projectId: string;
let sessions: Sessions | undefined;
let messages: MessageAttachments;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-sessions-"));
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
  const repo = await makeRepo("chatty");
  repoDir = dirname(repo);
  projectId = (await projects.add({ path: repo })).id;
  messages = messagesWith(dataDir);
});
afterEach(async () => {
  await sessions?.close();
  sessions = undefined;
  stores.close();
  for (const dir of [dataDir, repoDir]) rmSync(dir, { recursive: true, force: true });
});

function open(
  adapter: AgentAdapter = fakeAdapter({ chunkDelayMs: 1 }),
  idleCloseMs?: number,
  startedFrom?: SessionsOptions["startedFrom"],
) {
  sessions = new Sessions({
    db: stores.db,
    projects,
    adapter,
    emptyFolder: join(dataDir, "no-files"),
    messages,
    flushMs: 5,
    ...(idleCloseMs === undefined ? {} : { idleCloseMs }),
    ...(startedFrom ? { startedFrom } : {}),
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

/** All its agent has said. */
async function everythingSaid(list: Sessions, id: string): Promise<string> {
  const iterator = list.follow(id, undefined);
  const snapshot = (await iterator.next()).value;
  await iterator.return?.();
  if (snapshot?.type !== "snapshot") throw new Error("No snapshot came");
  return snapshot.data.entries
    .flatMap(({ event }) => (event.type === "text" ? [event.text] : []))
    .join("\n");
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

/** Says this in the Session, and reads all it has said once its agent has answered. */
async function answerTo(list: Sessions, id: string, text: string): Promise<string> {
  const before = list.get(id)?.lastTurn?.at ?? 0;
  await new Promise((resolve) => setTimeout(resolve, 2));
  await list.send(id, text);
  await settled(list, id, ({ state, lastTurn }) => state === "idle" && lastTurn!.at > before);
  return everythingSaid(list, id);
}

/** Says "reasoning" in the Session, and reads what its agent answers. */
const reasons = async (list: Sessions, id: string): Promise<string | undefined> =>
  (await answerTo(list, id, "reasoning")).split("\n").at(-1);

test("a Project's instructions hold in every chat there, and changed ones from the next message on", async () => {
  const adapter = fakeAdapter({ chunkDelayMs: 1 });
  const start = vi.spyOn(adapter, "start");
  const list = open(adapter);
  const { id: garden } = await projects.add({ name: "Garden" });
  const { id } = await list.create({ projectId: garden, text: "hello" });
  await settled(list, id, (session) => session.lastTurn !== null);
  expect(await answerTo(list, id, "instructed")).toMatch(/Instructed: nothing$/);

  projects.update({ id: garden, instructions: "Write German." });
  const states: SessionState[] = [];
  const stop = list.onChange((session) => states.push(session.state));
  expect(await answerTo(list, id, "instructed")).toMatch(
    /Instructed: The person wrote these instructions for every chat in their Project “Garden”[^]*\n\nWrite German\.$/,
  );
  stop();
  // The agent started anew for it, and nothing was cut off.
  expect(states).not.toContain("interrupted");
  expect(start).toHaveBeenCalledTimes(2);
  expect(start.mock.calls[1]![0]).toMatchObject({ resume: expect.anything() });
  await answerTo(list, id, "hello again");
  expect(start).toHaveBeenCalledTimes(2);

  // Nowhere else.
  for (const elsewhere of [projectId, null]) {
    const other = await list.create({ projectId: elsewhere, text: "instructed" });
    await settled(list, other.id, (session) => session.lastTurn !== null);
    expect(await everythingSaid(list, other.id)).toBe("Instructed: nothing");
  }
});

test("instructions changed while a turn runs wait for the message after it", async () => {
  const list = open();
  const { id: garden } = await projects.add({ name: "Garden" });
  const { id } = await list.create({ projectId: garden, text: "ask" });
  await settled(list, id, inState("needs-you"));
  projects.update({ id: garden, instructions: "Write German." });
  expect(list.get(id)?.state).toBe("needs-you");
  await list.stop(id);
  await settled(list, id, inState("idle"));
  expect(await answerTo(list, id, "instructed")).toMatch(/Write German\.$/);
});

test("a Chat reasons as much as was picked, before it starts and after", async () => {
  const adapter = fakeAdapter({ chunkDelayMs: 1 });
  const start = vi.spyOn(adapter, "start");
  const list = open(adapter);
  const { id, reasoning } = await list.create({ projectId, text: "hello", reasoning: "high" });
  expect(reasoning).toBe("high");
  await settled(list, id, (session) => session.lastTurn !== null);
  expect(await reasons(list, id)).toBe("Reasoning: high.");

  const before = list.get(id)!;
  // It is no news of the chat, which keeps its place in the lists.
  expect(await list.setReasoning(id, "low")).toEqual({ ...before, reasoning: "low" });
  expect(await reasons(list, id)).toBe("Reasoning: low.");
  expect(start).toHaveBeenCalledOnce();
});

test("back to the default, the agent starts anew and reads its own settings", async () => {
  const adapter = fakeAdapter({ chunkDelayMs: 1 });
  const start = vi.spyOn(adapter, "start");
  const list = open(adapter);
  const { id } = await list.create({ projectId, text: "hello", reasoning: "max" });
  await settled(list, id, (session) => session.lastTurn !== null);

  // The message is sent before that is through, and waits for it.
  const set = list.setReasoning(id, null);
  expect(await reasons(list, id)).toBe("Reasoning: default.");
  expect(await set).not.toHaveProperty("reasoning");
  expect(start).toHaveBeenCalledTimes(2);
  expect(start.mock.calls[1]![0]).toMatchObject({ resume: expect.anything() });
  expect(start.mock.calls[1]![0]).not.toHaveProperty("reasoning");
});

test("picked while a turn runs, it holds for the message after", async () => {
  const list = open();
  const { id } = await list.create({ projectId, text: "approve" });
  await settled(list, id, inState("needs-you"));
  for (const level of ["medium", null, "xhigh"] as const) await list.setReasoning(id, level);
  expect(list.get(id)).toMatchObject({ state: "needs-you", reasoning: "xhigh" });
  await list.stop(id);
  await settled(list, id, inState("idle"));
  expect(await reasons(list, id)).toBe("Reasoning: xhigh.");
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
    start: () => Promise.reject(new AgentStartError(() => "Claude Code 2.1.1 is too old.")),
    complete: () => Promise.reject(new AgentStartError(() => "Claude Code 2.1.1 is too old.")),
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

test("an agent without image prompts gets a picture as a file it can open, not as an image", async () => {
  const plain = fakeAdapter({ chunkDelayMs: 1 });
  const id = "a".repeat(64);
  const path = join(dataDir, id);
  writeFileSync(path, photo);
  messages = messagesWith(dataDir, { [id]: path });
  const start = vi.fn<AgentAdapter["start"]>(plain.start);
  const list = open({
    start,
    complete: plain.complete,
    definition: {
      ...fakeAgentDefinition,
      capabilities: { ...fakeAgentDefinition.capabilities, imagePrompts: false },
    },
  });
  const attachments = await messages.take([{ id, name: "gauge.png" }]);
  const { id: sessionId } = await list.create({ projectId, text: "look", attachments });
  await settled(list, sessionId, inState("idle"));
  const said = await everythingSaid(list, sessionId);
  expect(said).toContain("not shown here): ");
  expect(said).not.toContain("[1 image]");
  // It may read what is there without asking.
  const { readable } = start.mock.calls[0]![0];
  expect(said).toContain(readable);
});

test("messages reach the agent in the order they were sent, however long their files take", async () => {
  const id = "a".repeat(64);
  const path = join(dataDir, id);
  writeFileSync(path, photo);
  messages = messagesWith(dataDir, { [id]: path });
  const list = open();
  const { id: sessionId } = await list.create({ projectId, text: "one" });
  await settled(list, sessionId, inState("idle"));
  const attachments = await messages.take([{ id, name: "gauge.png" }]);
  const slow = vi.spyOn(messages, "forAgent");
  slow.mockImplementationOnce(async (_session, text) => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { text, images: [], files: [] };
  });
  await Promise.all([list.send(sessionId, "two", attachments), list.send(sessionId, "three")]);
  await settled(list, sessionId, inState("idle"));
  const said = await everythingSaid(list, sessionId);
  expect(said.indexOf("You said: two")).toBeLessThan(said.indexOf("You said: three"));
  expect(said).toContain("You said: two");
});

/** An agent that doesn't take the first message it gets. */
function refusingOnce(): AgentAdapter {
  const plain = fakeAdapter({ chunkDelayMs: 1 });
  let refuses = true;
  return {
    ...plain,
    start: async (spec, emit) => {
      const agent = await plain.start(spec, emit);
      const send = agent.send.bind(agent);
      agent.send = async (...message) => {
        if (!refuses) return send(...message);
        refuses = false;
        return "rejected";
      };
      return agent;
    },
  };
}

const about = () => "It is about the Page on beds.";
test.for(["the same agent", "one started after a restart"])(
  "what a chat was started from goes with the first message its agent takes: %s",
  async (which) => {
    let list = open(refusingOnce(), undefined, about);
    const refused = await list.create({ projectId, text: "Do what this Page describes." });
    expect(refused.lastTurn).toMatchObject({ verdict: "failure" });
    if (which !== "the same agent") {
      await list.close();
      list = open(undefined, undefined, about);
    }
    // Two at once: only the first of them brings it.
    await Promise.all([
      list.send(refused.id, "Do what this Page describes."),
      list.send(refused.id, "And be quick."),
    ]);
    await settled(list, refused.id, inState("idle"));
    await list.send(refused.id, "Thanks.");
    await settled(list, refused.id, inState("idle"));
    const said = await everythingSaid(list, refused.id);
    expect(said).toContain(`You said: Do what this Page describes.\n\n${about()}`);
    expect(said.split(about())).toHaveLength(2);
  },
);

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
