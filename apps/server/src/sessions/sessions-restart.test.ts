// Plan step 4.7: a server killed mid-Session comes back with the Session
// interrupted, and Resume continues the same conversation.

import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TranscriptEvent } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

let first: SpawnedServer | undefined;
let second: SpawnedServer | undefined;
let repo: string;
let dataDir: string;
beforeAll(async () => {
  repo = await makeRepo("resumable");
  first = await spawnServer(["--agent", "fake"]);
  dataDir = first.dataDir;
});
afterAll(async () => {
  await second?.stop();
  await first?.stop();
  rmSync(dirname(repo), { recursive: true, force: true });
  rmSync(dataDir, { recursive: true, force: true });
});

/** The provider handle the server stored for a Session. */
function storedHandle(sessionId: string): string | null {
  const db = new DatabaseSync(join(dataDir, "loom.db"), { readOnly: true });
  try {
    const row = db.prepare("SELECT handle FROM sessions WHERE id = ?").get(sessionId) as
      | { handle: string | null }
      | undefined;
    return row?.handle ?? null;
  } finally {
    db.close();
  }
}

async function transcriptOf(server: SpawnedServer, sessionId: string): Promise<TranscriptEvent[]> {
  const client = await connectClient(server);
  const events = await client.client.session.subscribe({ sessionId });
  const snapshot = await events.next();
  await events.return?.();
  client.close();
  if (snapshot.done || snapshot.value.type !== "snapshot") throw new Error("no snapshot");
  return snapshot.value.data.entries.map((entry) => entry.event);
}

test("killing the server mid-Session, then pressing Resume, continues the same conversation", async () => {
  const actor = await connectClient(first!);
  const project = await actor.client.project.add({ path: repo });
  const session = await actor.client.session.create({ projectId: project.id, text: "hang on" });
  expect(session.state).toBe("working");
  // Let the turn stream for a moment, then kill the server outright.
  await new Promise((resolve) => setTimeout(resolve, 300));
  actor.close();
  const handle = storedHandle(session.id);
  expect(handle).toBeTruthy();
  const exited = new Promise((resolve) => first!.child.once("exit", resolve));
  first!.child.kill("SIGKILL");
  await exited;

  second = await spawnServer(["--agent", "fake"], { dataDir });
  const client = await connectClient(second);
  const list = await client.client.session.list();
  const listed = await list.next();
  await list.return?.();
  if (listed.done) throw new Error("the list ended");
  const interrupted =
    listed.value.type === "snapshot"
      ? listed.value.data.find((candidate) => candidate.id === session.id)
      : undefined;
  expect(interrupted).toMatchObject({ state: "interrupted", lastTurn: { verdict: "interrupted" } });
  expect(await transcriptOf(second, session.id)).toContainEqual({
    type: "turn-ended",
    verdict: "interrupted",
  });

  // Only an interrupted Session can be resumed.
  const resumed = await client.client.session.resume({ sessionId: session.id });
  expect(resumed.state).toBe("working");
  await expect(client.client.session.resume({ sessionId: session.id })).rejects.toMatchObject({
    code: "CONFLICT",
  });

  for (let tries = 0; tries < 200; tries++) {
    const events = await transcriptOf(second, session.id);
    if (events.some((event) => event.type === "text" && event.text === "You said: Continue.")) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const events = await transcriptOf(second, session.id);
  expect(events).toContainEqual({ type: "user-message", text: "hang on" });
  expect(events).toContainEqual({ type: "user-message", text: "Continue." });
  expect(events).toContainEqual(
    expect.objectContaining({ type: "text", text: "You said: Continue." }),
  );
  // The same conversation: the agent resumed from the handle stored before the kill.
  expect(storedHandle(session.id)).toBe(handle);
  client.close();
});
