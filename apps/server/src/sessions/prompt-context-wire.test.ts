// Images of the checkout that go with a message: read from it, and kept with the
// message like the person's own (message-attachments-wire.test.ts).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  workspaceRefusalData,
  type LiveEvent,
  type SessionDelta,
  type SessionSnapshot,
  type TranscriptEvent,
} from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { idOf } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** A 1×1 transparent PNG. */
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

let server: SpawnedServer;
let repo: string;
let outside: string;
let projectId: string;
beforeAll(async () => {
  repo = await makeRepo("pictured");
  writeFileSync(join(repo, "logo.png"), png);
  writeFileSync(join(repo, "notes.md"), "# Notes\n");
  await runGit(["add", "-A"], { cwd: repo, kind: "write" });
  await runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", "commit", "-m", "Logo"], {
    cwd: repo,
    kind: "write",
  });
  outside = mkdtempSync(join(tmpdir(), "loom-outside-"));
  writeFileSync(join(outside, "secret.png"), png);
  server = await spawnServer(["--agent", "fake"]);
  const { client, close } = await connectClient(server);
  projectId = (await client.project.add({ path: repo })).id;
  close();
});
afterAll(async () => {
  await server?.stop();
  for (const dir of [repo && dirname(repo), outside]) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

/** The Session's Transcript events, read until the agent says something whole. */
async function untilAnswer(
  events: AsyncIterator<LiveEvent<SessionSnapshot, SessionDelta>>,
): Promise<TranscriptEvent[]> {
  const seen: TranscriptEvent[] = [];
  for (;;) {
    const result = await events.next();
    if (result.done) throw new Error("the stream ended");
    const event = result.value;
    const entries =
      event.type === "snapshot"
        ? event.data.entries
        : event.data.type === "entry"
          ? [event.data.entry]
          : [];
    for (const entry of entries) {
      seen.push(entry.event);
      if (entry.event.type === "text") return seen;
    }
  }
}

test("an image of the checkout is read from it, kept with the message, and shown to the agent", async () => {
  const { client, close } = await connectClient(server);
  try {
    const session = await client.session.create({ projectId, text: "first" });
    const events = await client.session.subscribe({ sessionId: session.id });
    await untilAnswer(events);
    await client.session.send({
      sessionId: session.id,
      text: "And this one?",
      images: [{ name: "logo.png", path: "logo.png" }],
    });
    const seen = await untilAnswer(events);
    await events.return?.();
    expect(seen).toContainEqual({
      type: "user-message",
      text: "And this one?",
      attachments: [{ id: idOf(png), name: "logo.png", size: png.length, width: 1, height: 1 }],
    });
    const { text } = seen.at(-1) as { text: string };
    expect(text).toMatch(/^You said: And this one\?[^]* \[1 image\]$/);
  } finally {
    close();
  }
});

test("an image outside the checkout, or a file that isn't an image, is refused", async () => {
  const { client, close } = await connectClient(server);
  try {
    const leaving = client.session.create({
      projectId,
      text: "look",
      images: [{ name: "secret.png", path: join(outside, "secret.png") }],
    });
    await expect(leaving).rejects.toMatchObject({ code: "CONFLICT" });
    const error = await leaving.catch((caught: unknown) => caught);
    expect(workspaceRefusalData.parse((error as { data: unknown }).data).reason).toBe(
      "outside-checkout",
    );

    await expect(
      client.session.create({
        projectId,
        text: "look",
        images: [{ name: "notes.md", path: "notes.md" }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  } finally {
    close();
  }
});
