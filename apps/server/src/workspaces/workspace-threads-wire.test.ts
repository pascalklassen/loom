// A workspace's threads over the wire: several Sessions work in its one
// Worktree, one at a time. Sending to one while another works is refused with a
// code, and the client offers Stop on that one.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  workspaceRefusalData,
  type LiveEvent,
  type Session,
  type WorkspaceDelta,
  type WorkspaceSnapshot,
} from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let repo: string;
let worktrees: string;
let projectId: string;
beforeAll(async () => {
  repo = await makeRepo("threads");
  worktrees = mkdtempSync(join(tmpdir(), "loom-wire-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
  const { client, close } = await connectClient(server);
  projectId = (await client.project.add({ path: repo })).id;
  close();
});
afterAll(async () => {
  await server?.stop();
  if (repo) rmSync(dirname(repo), { recursive: true, force: true });
  if (worktrees) rmSync(worktrees, { recursive: true, force: true });
});

/** What a client following the workspace knows of its Sessions. */
class Threads {
  readonly sessions = new Map<string, Session>();
  sessionId: string | null = null;

  apply(event: LiveEvent<WorkspaceSnapshot, WorkspaceDelta>): void {
    if (event.type === "snapshot") {
      this.sessions.clear();
      for (const session of event.data.sessions) this.sessions.set(session.id, session);
      this.sessionId = event.data.workspace.sessionId;
    } else if (event.data.type === "session") {
      this.sessions.set(event.data.session.id, event.data.session);
    } else if (event.data.type === "workspace") {
      this.sessionId = event.data.workspace.sessionId;
    }
  }
}

test("a Workspace holds two Sessions, and only one of them works at a time", async () => {
  const { client, close } = await connectClient(server);
  const created = await client.workspace.create({ projectId, text: "hang first" });

  const threads = new Threads();
  const events = (await client.workspace.subscribe({ workspaceId: created.id }))[
    Symbol.asyncIterator
  ]();
  /** Follows the workspace until `done` holds. */
  const until = async (done: () => boolean) => {
    while (!done()) {
      const result = await events.next();
      if (result.done) throw new Error("the stream ended");
      threads.apply(result.value);
    }
  };

  // The first Session works on the first message, and keeps working.
  await until(() => [...threads.sessions.values()].some((s) => s.state === "working"));
  const first = threads.sessionId!;
  expect(threads.sessions.get(first)).toMatchObject({ workspaceId: created.id, state: "working" });

  // A second thread can't start while the first works.
  const refused = await client.workspace
    .startSession({ workspaceId: created.id, text: "hello" })
    .catch((error) => error);
  expect(refused).toMatchObject({ code: "CONFLICT", message: expect.any(String) });
  expect(workspaceRefusalData.parse(refused.data)).toEqual({ reason: "another-session-working" });
  expect(await client.workspace.sessions({ workspaceId: created.id })).toHaveLength(1);

  // Once it is stopped, the second starts, and becomes the workspace's current Session.
  await client.session.stop({ sessionId: first });
  await until(() => threads.sessions.get(first)?.state === "idle");
  const second = await client.workspace.startSession({
    workspaceId: created.id,
    text: "hang second",
  });
  expect(second).toMatchObject({ workspaceId: created.id });
  await until(
    () => threads.sessionId === second.id && threads.sessions.get(second.id)?.state === "working",
  );

  // Sending to the first while the second works is refused with the same code.
  const refusedSend = await client.session
    .send({ sessionId: first, text: "again" })
    .catch((error) => error);
  expect(refusedSend).toMatchObject({ code: "CONFLICT" });
  expect(workspaceRefusalData.parse(refusedSend.data)).toEqual({
    reason: "another-session-working",
  });

  // Both are listed, newest first, and the first stayed idle.
  const listed = await client.workspace.sessions({ workspaceId: created.id });
  expect(listed.map((session) => session.id)).toEqual([second.id, first]);
  expect(listed[1]!.state).toBe("idle");

  await client.session.stop({ sessionId: second.id });
  await events.return?.();
  close();
});

test("a new chat takes the Workspace's model, reasoning and permissions, or its own", async () => {
  const { client, close } = await connectClient(server);
  const created = await client.workspace.create({
    projectId,
    name: "Two ways",
    model: "opus",
    reasoning: "high",
    permissionMode: "accept-edits",
  });
  // The person sees them before the first chat.
  const itsOwn = { model: "opus", reasoning: "high", permissionMode: "accept-edits" };
  expect(created).toMatchObject(itsOwn);
  for await (const event of await client.workspace.subscribe({ workspaceId: created.id })) {
    const { data } = event;
    if ("workspace" in data && data.workspace.state === "open") break;
  }

  const start = async (way: object) => {
    const session = await client.workspace.startSession({
      workspaceId: created.id,
      text: "hello",
      ...way,
    });
    await client.session.stop({ sessionId: session.id });
    return session;
  };
  expect(await start({})).toMatchObject(itsOwn);
  expect(await start({ model: "haiku", reasoning: "low", permissionMode: "ask" })).toMatchObject({
    model: "haiku",
    reasoning: "low",
    permissionMode: "ask",
  });
  // Null is the agent's own default, not the Workspace's model.
  expect(await start({ model: null })).not.toHaveProperty("model");
  expect(await start({ reasoning: null })).not.toHaveProperty("reasoning");
  close();
});

test("a closed Workspace keeps its chat, to read only", async () => {
  const { client, close } = await connectClient(server);
  const created = await client.workspace.create({ projectId, text: "hello from before" });
  let sessionId: string | undefined;
  for await (const { data } of await client.workspace.subscribe({ workspaceId: created.id })) {
    if ("workspace" in data) sessionId = data.workspace.sessionId ?? sessionId;
    if (sessionId) break;
  }
  await client.workspace.close({ workspaceId: created.id, discard: true });

  const refused = await client.session
    .send({ sessionId: sessionId!, text: "one more thing" })
    .catch((error) => error);
  expect(refused).toMatchObject({ code: "CONFLICT" });
  expect(workspaceRefusalData.parse(refused.data)).toEqual({ reason: "workspace-ended" });

  // What was said stays, and what was refused isn't in it.
  for await (const event of await client.session.subscribe({ sessionId: sessionId! })) {
    if (event.type !== "snapshot") continue;
    const said = event.data.entries.flatMap((entry) =>
      entry.event.type === "user-message" ? [entry.event.text] : [],
    );
    expect(said).toEqual(["hello from before"]);
    break;
  }
  close();
});
