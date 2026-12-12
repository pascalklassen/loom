// The `loom` command's read commands (plan step 6.5) against the real server,
// running the fake agent: it finds the server through server.json, signs in
// with the owner token, and prints what the procedures answer.

import { fork } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Project, Session } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { makeRepo } from "./testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "./testing/spawn-server.ts";
import { connectClient, type WsClient } from "./testing/ws-client.ts";

const cliMain = fileURLToPath(new URL("../../cli/src/main.ts", import.meta.url));

let server: SpawnedServer;
let owner: WsClient;
let repo: string;
let worktrees: string;
let project: Project;
let chat: Session;
let asking: Session;

beforeAll(async () => {
  worktrees = mkdtempSync(join(tmpdir(), "loom-cli-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
  owner = await connectClient(server);
  repo = await makeRepo("shop");
  project = await owner.client.project.add({ path: repo });
  chat = await owner.client.session.create({ projectId: project.id, text: "hello there" });
  asking = await owner.client.session.create({ projectId: project.id, text: "ask which colour" });
  await owner.client.workspace.create({ projectId: project.id, text: "hello from a Workspace" });
  await until(async () => {
    const sessions = await sessionList();
    return (
      sessions.find((session) => session.id === chat.id)?.state === "idle" &&
      sessions.find((session) => session.id === asking.id)?.state === "needs-you"
    );
  });
}, 60_000);
afterAll(async () => {
  owner?.close();
  await server?.stop();
  for (const dir of [worktrees, repo && dirname(repo)]) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

async function sessionList(): Promise<Session[]> {
  const events = await owner.client.session.list();
  const first = await events.next();
  await events.return?.();
  return (first.value as { data: Session[] }).data;
}

async function until(done: () => Promise<boolean>): Promise<void> {
  for (let tries = 0; !(await done()); tries += 1) {
    if (tries > 200) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function loom(...args: string[]): Promise<{ code: number | null; out: string; err: string }> {
  const child = fork(cliMain, args, { stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let out = "";
  let err = "";
  child.stdout?.on("data", (chunk) => (out += String(chunk)));
  child.stderr?.on("data", (chunk) => (err += String(chunk)));
  return new Promise((resolve) => child.once("exit", (code) => resolve({ code, out, err })));
}

const ask = (...args: string[]) => loom(...args, "--data-dir", server.dataDir);

test("status names the server and the Sessions that work or wait", async () => {
  const text = await ask("status");
  expect(text.code).toBe(0);
  expect(text.out).toContain(`Loom is running at http://127.0.0.1:${server.port}`);
  expect(text.out).toContain("Waiting for you: 1.");
  expect(text.out).toMatch(/needs you\s+shop\s+ask which colour/);

  const json = JSON.parse((await ask("status", "--json")).out) as {
    origin: string;
    sessions: { id: string }[];
  };
  expect(json.origin).toBe(`http://127.0.0.1:${server.port}`);
  expect(json.sessions.map((session) => session.id)).toContain(asking.id);
});

test("projects, workspaces and sessions list what the server has", async () => {
  const projects = JSON.parse((await ask("projects", "--json")).out) as Project[];
  expect(projects).toEqual([project]);
  expect((await ask("projects")).out).toMatch(new RegExp(`shop\\s+main\\s+.*shop`));

  const workspaces = JSON.parse((await ask("workspaces", "--json", "--project", "shop")).out) as {
    title: string;
  }[];
  expect(workspaces.map((workspace) => workspace.title)).toEqual(["hello from a Workspace"]);
  expect((await ask("workspaces", "--project", "elsewhere")).out).toBe(
    "No workspaces in elsewhere.\n",
  );

  const sessions = await ask("sessions");
  expect(sessions.out).toMatch(/STATE\s+PROJECT\s+TITLE\s+ID/);
  expect(sessions.out).toContain("hello there");
  expect(sessions.out).toContain(chat.id);
});

test("transcript prints a Session's conversation", async () => {
  const text = await ask("transcript", chat.id);
  expect(text.code).toBe(0);
  expect(text.out).toContain("You: hello there");
  expect(text.out).toContain("fake: You said: hello there");

  const json = JSON.parse((await ask("transcript", chat.id, "--json")).out) as {
    session: { id: string };
    entries: unknown[];
  };
  expect(json.session.id).toBe(chat.id);
  expect(json.entries.length).toBeGreaterThan(1);
});

test("link prints a sign-in link that works once", async () => {
  const { url } = JSON.parse((await ask("link", "--json")).out) as { url: string };
  expect(url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${server.port}/login#[\\w-]{22}$`));
  expect((await ask("link")).out).toMatch(/Works once, until/);
});

test("mistakes and a missing server get their own exit codes and plain words", async () => {
  const unknownSession = await ask("transcript", "00000000-0000-4000-8000-000000000000");
  expect(unknownSession.code).toBe(1);
  expect(unknownSession.err).toMatch(/^Loom said no: /);

  const extra = await ask("projects", "surplus");
  expect(extra.code).toBe(2);
  expect(extra.err).toMatch(/takes no arguments/);

  const empty = mkdtempSync(join(tmpdir(), "loom-cli-empty-"));
  try {
    const missing = await loom("status", "--data-dir", empty);
    expect(missing.code).toBe(3);
    expect(missing.err).toMatch(
      /Loom isn't running: there's no .*server\.json\. Start the Loom app, or run `loom serve`\./,
    );
    // A server.json left by a server that was killed.
    writeFileSync(
      join(empty, "server.json"),
      JSON.stringify({ pid: 1, port: 1, contractVersion: 0, secret: "gone", startedAt: 0 }),
    );
    const stale = await loom("projects", "--data-dir", empty);
    expect(stale.code).toBe(3);
    expect(stale.err).toMatch(/Loom isn't running: nothing answers at http:\/\/127\.0\.0\.1:1\./);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
