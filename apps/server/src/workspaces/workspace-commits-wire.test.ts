// The person's commits over the wire: a commit of what is staged lands on the
// Workspace branch; recent commits list it with the agent's own and the base
// branch's before them; a message is drafted from the staged diff without
// touching a Session; and Landing after several commits still puts one squash
// commit on the base branch.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { workspaceRefusalData, type Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const identity = ["-c", "user.name=T", "-c", "user.email=t@t.invalid"];
const git = async (cwd: string, ...args: string[]) =>
  (await runGit([...identity, ...args], { cwd, kind: "write" })).stdout;

type Client = Awaited<ReturnType<typeof connectClient>>["client"];

let server: SpawnedServer;
let repo: string;
let worktrees: string;
let projectId: string;
beforeAll(async () => {
  repo = await makeRepo("committing");
  // The person's commits take the repository's identity, as `git commit` would.
  await git(repo, "config", "user.name", "Person");
  await git(repo, "config", "user.email", "person@example.invalid");
  writeFileSync(join(repo, "notes.txt"), "one\ntwo\n");
  await git(repo, "add", "-A");
  await git(repo, "commit", "-m", "Notes");

  worktrees = mkdtempSync(join(tmpdir(), "loom-wire-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
  const { client, close } = await connectClient(server);
  projectId = (await client.project.add({ path: repo })).id;
  close();
});
afterAll(async () => {
  await server?.stop();
  for (const dir of [repo && dirname(repo), worktrees]) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

/** A new open Workspace of the Project, its Worktree's path and branch. */
async function openWorkspace(client: Client) {
  const created = await client.workspace.create({ projectId, text: "hello" });
  const events = await client.workspace.subscribe({ workspaceId: created.id });
  for await (const event of events) {
    const workspace: Workspace | undefined =
      event.type === "snapshot"
        ? event.data.workspace
        : (event.data as { workspace?: Workspace }).workspace;
    if (workspace?.state === "open") {
      return { id: created.id, path: workspace.worktree!.path, branch: workspace.worktree!.branch };
    }
  }
  throw new Error("The Workspace never opened");
}

/** The Workspace's Sessions, once its first turn has ended and they are idle. */
async function firstTurnEnded(client: Client, workspaceId: string) {
  for (let i = 0; i < 500; i += 1) {
    const sessions = await client.workspace.sessions({ workspaceId });
    const settled = sessions.every((session) => session.state === "idle" && session.lastTurn);
    if (sessions.length > 0 && settled) return sessions;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("The first turn never ended");
}

async function refusalOf(call: Promise<unknown>) {
  const error = await call.then(
    () => {
      throw new Error("Expected a refusal");
    },
    (caught: unknown) => caught,
  );
  expect(error).toMatchObject({ code: "CONFLICT", message: expect.any(String) });
  return workspaceRefusalData.parse((error as { data: unknown }).data).reason;
}

test("a commit of what is staged lands on the Workspace branch, beside the agent's own", async () => {
  const { client, close } = await connectClient(server);
  try {
    const workspace = await openWorkspace(client);
    writeFileSync(join(workspace.path, "notes.txt"), "one\ntwo\nthree\n");
    writeFileSync(join(workspace.path, "later.txt"), "not staged\n");
    await client.git.stage({ workspaceId: workspace.id, path: "notes.txt" });

    const committed = await client.git.commit({
      workspaceId: workspace.id,
      message: "Count to three\n\nThe notes needed a third line.\n",
    });
    expect(committed.commit).toMatchObject({
      subject: "Count to three",
      author: "Person",
      onBranch: true,
    });
    // What wasn't staged stays out of the commit.
    expect(committed.status).toMatchObject({ staged: [], conflicted: [] });
    expect(committed.status.unstaged.map((file) => file.path)).toEqual(["later.txt"]);

    const tip = (await git(repo, "rev-parse", workspace.branch)).trim();
    expect(tip).toBe(committed.commit.hash);
    expect(await git(repo, "log", "-1", "--format=%B", workspace.branch)).toBe(
      "Count to three\n\nThe notes needed a third line.\n\n",
    );
    expect(await git(repo, "show", "--name-only", "--format=", workspace.branch)).toBe(
      "notes.txt\n",
    );

    // The agent commits with git in its Worktree, as before.
    await git(workspace.path, "add", "later.txt");
    await git(workspace.path, "commit", "-m", "Add later");

    const commits = await client.git.recentCommits({ workspaceId: workspace.id });
    expect(commits.map(({ subject, onBranch }) => ({ subject, onBranch }))).toEqual([
      { subject: "Add later", onBranch: true },
      { subject: "Count to three", onBranch: true },
      { subject: "Notes", onBranch: false },
      { subject: "First", onBranch: false },
    ]);
    expect(commits[0]!.author).toBe("T");
    expect(Date.now() - commits[0]!.at).toBeLessThan(10 * 60_000);
    expect(await client.git.recentCommits({ workspaceId: workspace.id, limit: 1 })).toHaveLength(1);
  } finally {
    close();
  }
});

test("committing and drafting with nothing staged are refused with nothing-staged", async () => {
  const { client, close } = await connectClient(server);
  try {
    const workspace = await openWorkspace(client);
    writeFileSync(join(workspace.path, "notes.txt"), "changed, not staged\n");
    expect(
      await refusalOf(client.git.commit({ workspaceId: workspace.id, message: "Nothing" })),
    ).toBe("nothing-staged");
    expect(await refusalOf(client.git.draftMessage({ workspaceId: workspace.id }))).toBe(
      "nothing-staged",
    );
  } finally {
    close();
  }
});

test("a message is drafted from the staged diff, and no Session is touched", async () => {
  const { client, close } = await connectClient(server);
  try {
    const workspace = await openWorkspace(client);
    writeFileSync(join(workspace.path, "notes.txt"), "one\ntwo\nthree\n");
    writeFileSync(join(workspace.path, "fresh.txt"), "new\n");
    await client.git.stageAll({ workspaceId: workspace.id });
    // The first message's turn may still be ending, which updates its Session.
    const before = await firstTurnEnded(client, workspace.id);

    // The fake model names the files of the diff it was given.
    const drafted = await client.git.draftMessage({ workspaceId: workspace.id });
    expect(drafted.message).toBe("Change fresh.txt and notes.txt");

    const after = await client.workspace.sessions({ workspaceId: workspace.id });
    expect(after.map((session) => [session.id, session.updatedAt])).toEqual(
      before.map((session) => [session.id, session.updatedAt]),
    );
    // Drafting commits nothing: the change is still staged.
    const status = await client.git.status({ workspaceId: workspace.id });
    expect(status.staged.map((file) => file.path)).toEqual(["fresh.txt", "notes.txt"]);
  } finally {
    close();
  }
});

test("Landing after several commits puts one squash commit on the base branch", async () => {
  const { client, close } = await connectClient(server);
  try {
    const workspace = await openWorkspace(client);
    const baseTip = (await git(repo, "rev-parse", "main")).trim();
    writeFileSync(join(workspace.path, "a.txt"), "a\n");
    await client.git.stageAll({ workspaceId: workspace.id });
    await client.git.commit({ workspaceId: workspace.id, message: "Add a" });
    writeFileSync(join(workspace.path, "b.txt"), "b\n");
    await client.git.stageAll({ workspaceId: workspace.id });
    await client.git.commit({ workspaceId: workspace.id, message: "Add b" });
    // Left uncommitted: Landing commits it first.
    writeFileSync(join(workspace.path, "c.txt"), "c\n");

    const land = () =>
      client.workspace.land({
        workspaceId: workspace.id,
        route: "local",
        title: "Add a, b and c",
        checkOverride: "The Project has no check.",
      });
    // The first message's turn may still run; Landing waits for it.
    let landed: Workspace | undefined;
    for (const end = Date.now() + 20_000; !landed && Date.now() < end;) {
      landed = await land().catch(async (error: unknown) => {
        if ((error as { data?: { reason?: string } }).data?.reason !== "agent-working") throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return undefined;
      });
    }
    expect(landed?.landing?.route).toBe("local");

    expect(await git(repo, "log", "--format=%s", `${baseTip}..main`)).toBe("Add a, b and c\n");
    expect((await git(repo, "rev-parse", "main^")).trim()).toBe(baseTip);
    expect(
      (await git(repo, "show", "--name-only", "--format=", "main")).split("\n").filter(Boolean),
    ).toEqual(["a.txt", "b.txt", "c.txt"]);
  } finally {
    close();
  }
});
