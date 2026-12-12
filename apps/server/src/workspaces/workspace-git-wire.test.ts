// The person's own git over the wire (plan step 8.9): a Worktree's status
// with staged, unstaged, untracked and conflicted files and their line counts;
// a file's staged and unstaged diff; staging and unstaging a file or
// everything, seen in `git diff --cached`; and status changes arriving on
// `workspace.subscribe` after the Worktree's files or its index change.

import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { workspaceRefusalData, type GitStatus, type Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { CommandError, runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const identity = ["-c", "user.name=T", "-c", "user.email=t@t.invalid"];
const git = async (cwd: string, ...args: string[]) =>
  (await runGit([...identity, ...args], { cwd, kind: "write" })).stdout;

let server: SpawnedServer;
let repo: string;
let worktrees: string;
let projectId: string;
beforeAll(async () => {
  repo = await makeRepo("staged");
  writeFileSync(join(repo, "README.md"), "# Staged\n");
  writeFileSync(join(repo, "notes.txt"), "one\ntwo\nthree\n");
  writeFileSync(join(repo, "old.txt"), "going soon\n");
  writeFileSync(join(repo, "clash.txt"), "base\n");
  await git(repo, "add", "-A");
  await git(repo, "commit", "-m", "Files");
  // A branch whose clash.txt disagrees with main's: merging it conflicts.
  await git(repo, "checkout", "-b", "side");
  writeFileSync(join(repo, "clash.txt"), "side\n");
  await git(repo, "commit", "-am", "Side");
  await git(repo, "checkout", "main");
  writeFileSync(join(repo, "clash.txt"), "main\n");
  await git(repo, "commit", "-am", "Main");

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

/** A new open Workspace of the Project, and its Worktree's path. */
async function openWorkspace(client: Awaited<ReturnType<typeof connectClient>>["client"]) {
  const created = await client.workspace.create({ projectId, text: "hello" });
  const events = await client.workspace.subscribe({ workspaceId: created.id });
  for await (const event of events) {
    const workspace: Workspace | undefined =
      event.type === "snapshot"
        ? event.data.workspace
        : (event.data as { workspace?: Workspace }).workspace;
    if (workspace?.state === "open") return { id: created.id, path: workspace.worktree!.path };
  }
  throw new Error("The Workspace never opened");
}

/** Text as git may check it out on Windows, with LF line ends. */
const normalize = (text: string | null) => text?.replaceAll("\r\n", "\n") ?? null;

/** Paths and statuses of a status list, for comparing. */
const brief = (files: GitStatus["staged"]) =>
  files.map(({ path, status, additions, deletions }) => ({ path, status, additions, deletions }));

test("status tells staged, unstaged, untracked and conflicted files apart, with line counts", async () => {
  const { client, close } = await connectClient(server);
  try {
    const workspace = await openWorkspace(client);
    const worktree = workspace.path;
    expect(await client.git.status({ workspaceId: workspace.id })).toEqual({
      staged: [],
      unstaged: [],
      conflicted: [],
    });

    // A merge won't start over staged changes: it goes first.
    await git(worktree, "merge", "side").catch((error: unknown) => {
      // Exit 1: the merge stopped on its conflict, as wanted.
      if (!(error instanceof CommandError && error.exitCode === 1)) throw error;
    });
    writeFileSync(join(worktree, "notes.txt"), "one\n2\nthree\nfour\n");
    writeFileSync(join(worktree, "fresh.txt"), "a\nb\n");
    writeFileSync(join(worktree, "added.txt"), "x\ny\nz\n");
    await git(worktree, "add", "added.txt");
    rmSync(join(worktree, "old.txt"));

    const status = await client.git.status({ workspaceId: workspace.id });
    expect(brief(status.staged)).toEqual([
      { path: "added.txt", status: "added", additions: 3, deletions: 0 },
    ]);
    expect(brief(status.unstaged)).toEqual([
      { path: "fresh.txt", status: "untracked", additions: 2, deletions: 0 },
      { path: "notes.txt", status: "modified", additions: 2, deletions: 1 },
      { path: "old.txt", status: "deleted", additions: 0, deletions: 1 },
    ]);
    expect(status.conflicted.map((file) => ({ path: file.path, status: file.status }))).toEqual([
      { path: "clash.txt", status: "conflicted" },
    ]);

    // Staging the conflicted file resolves it.
    writeFileSync(join(worktree, "clash.txt"), "both\n");
    const resolved = await client.git.stage({ workspaceId: workspace.id, path: "clash.txt" });
    expect(resolved.conflicted).toEqual([]);
    expect(brief(resolved.staged)).toContainEqual({
      path: "clash.txt",
      status: "modified",
      additions: 1,
      deletions: 1,
    });
  } finally {
    close();
  }
});

test("staging and unstaging a file, or everything, changes what git diff --cached shows", async () => {
  const { client, close } = await connectClient(server);
  try {
    const { id: workspaceId, path: worktree } = await openWorkspace(client);
    const cached = async () =>
      (await git(worktree, "diff", "--cached", "--name-only")).split("\n").filter(Boolean);
    writeFileSync(join(worktree, "notes.txt"), "one\ntwo\nthree\nfour\n");
    writeFileSync(join(worktree, "fresh.txt"), "new\n");
    rmSync(join(worktree, "old.txt"));

    const staged = await client.git.stage({ workspaceId, path: "notes.txt" });
    expect(await cached()).toEqual(["notes.txt"]);
    expect(brief(staged.staged)).toEqual([
      { path: "notes.txt", status: "modified", additions: 1, deletions: 0 },
    ]);
    expect(staged.unstaged.map((file) => file.path)).toEqual(["fresh.txt", "old.txt"]);

    // A deleted file stages as its deletion.
    await client.git.stage({ workspaceId, path: "old.txt" });
    expect(await cached()).toEqual(["notes.txt", "old.txt"]);

    const unstaged = await client.git.unstage({ workspaceId, path: "notes.txt" });
    expect(await cached()).toEqual(["old.txt"]);
    expect(unstaged.unstaged.map((file) => file.path)).toEqual(["fresh.txt", "notes.txt"]);

    const all = await client.git.stageAll({ workspaceId });
    expect(await cached()).toEqual(["fresh.txt", "notes.txt", "old.txt"]);
    expect(all.unstaged).toEqual([]);

    const none = await client.git.unstageAll({ workspaceId });
    expect(await cached()).toEqual([]);
    expect(none.staged).toEqual([]);
    // The Worktree's files are as they were: unstaging never touches them.
    expect(none.unstaged.map((file) => file.path)).toEqual(["fresh.txt", "notes.txt", "old.txt"]);
  } finally {
    close();
  }
});

test("a file's staged and unstaged diffs are apart", async () => {
  const { client, close } = await connectClient(server);
  try {
    const { id: workspaceId, path: worktree } = await openWorkspace(client);
    writeFileSync(join(worktree, "notes.txt"), "one\ntwo\nthree\nstaged\n");
    await client.git.stage({ workspaceId, path: "notes.txt" });
    writeFileSync(join(worktree, "notes.txt"), "one\ntwo\nthree\nstaged\nnot yet\n");
    writeFileSync(join(worktree, "fresh.txt"), "new\n");

    const staged = await client.git.diff({ workspaceId, path: "notes.txt", side: "staged" });
    expect([normalize(staged.original), normalize(staged.modified)]).toEqual([
      "one\ntwo\nthree\n",
      "one\ntwo\nthree\nstaged\n",
    ]);
    const unstaged = await client.git.diff({ workspaceId, path: "notes.txt", side: "unstaged" });
    expect([normalize(unstaged.original), normalize(unstaged.modified)]).toEqual([
      "one\ntwo\nthree\nstaged\n",
      "one\ntwo\nthree\nstaged\nnot yet\n",
    ]);
    const untracked = await client.git.diff({ workspaceId, path: "fresh.txt", side: "unstaged" });
    expect(untracked).toMatchObject({ original: null, unshown: null });
    expect(normalize(untracked.modified)).toBe("new\n");

    const outside = await client.git
      .diff({ workspaceId, path: "../escape.txt", side: "unstaged" })
      .catch((error: unknown) => error);
    expect(outside).toMatchObject({ code: "CONFLICT" });
    expect(workspaceRefusalData.parse((outside as { data: unknown }).data)).toEqual({
      reason: "outside-checkout",
    });
  } finally {
    close();
  }
});

test("a link out of the Worktree is never read through by status, diffs or the comparison", async () => {
  const { client, close } = await connectClient(server);
  const outside = mkdtempSync(join(tmpdir(), "loom-outside-"));
  try {
    writeFileSync(join(outside, "secret.txt"), "not yours\n");
    const { id: workspaceId, path: worktree } = await openWorkspace(client);
    symlinkSync(outside, join(worktree, "escape"), "junction");
    // A link to a file needs a privilege on Windows; without it only the folder link is tried.
    const fileLink = (() => {
      try {
        symlinkSync(join(outside, "secret.txt"), join(worktree, "leak.txt"), "file");
        return true;
      } catch {
        return false;
      }
    })();

    const refusal = await client.git
      .diff({ workspaceId, path: "escape/secret.txt", side: "unstaged" })
      .catch((error: unknown) => error);
    expect(workspaceRefusalData.parse((refusal as { data: unknown }).data)).toEqual({
      reason: "outside-checkout",
    });

    const status = await client.git.status({ workspaceId });
    const { files } = await client.workspace.changes({ workspaceId });
    const read: string[] = [];
    for (const file of status.unstaged) {
      const diff = await client.git
        .diff({ workspaceId, path: file.path, side: "unstaged" })
        .catch(() => null);
      read.push(diff?.modified ?? "");
    }
    for (const file of files) {
      const diff = await client.workspace
        .fileDiff({ workspaceId, path: file.path })
        .catch(() => null);
      read.push(diff?.modified ?? "");
    }
    expect(status.unstaged.some((file) => file.path === "leak.txt")).toBe(fileLink);
    expect(read.join("\n")).not.toContain("not yours");
  } finally {
    rmSync(outside, { recursive: true, force: true });
    close();
  }
});

test("status changes arrive on the Workspace's stream after files or the index change", async () => {
  const { client, close } = await connectClient(server);
  const abort = new AbortController();
  try {
    const { id: workspaceId, path: worktree } = await openWorkspace(client);
    const events = await client.workspace.subscribe({ workspaceId }, { signal: abort.signal });
    const statuses: GitStatus[] = [];
    const reading = (async () => {
      for await (const event of events) {
        const data = event.data as { type?: string; status?: GitStatus };
        if (event.type === "delta" && data.type === "git-status") statuses.push(data.status!);
      }
    })().catch(() => {});
    /** Waits for a status `seen` accepts, among those that arrive from now on. */
    const until = async (seen: (status: GitStatus) => boolean, touch?: () => void) => {
      const from = statuses.length;
      for (const end = Date.now() + 20_000; Date.now() < end;) {
        if (statuses.slice(from).some(seen)) return;
        touch?.();
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      throw new Error("No such git status arrived");
    };

    // The watch starts as the stream does: write until the change is seen.
    await until(
      (status) => status.unstaged.some((file) => file.path === "fresh.txt"),
      () => writeFileSync(join(worktree, "fresh.txt"), `new ${Date.now()}\n`),
    );

    // Staged from outside Loom: only the index changes, no file of the Worktree.
    const staged = until((status) => status.staged.some((file) => file.path === "fresh.txt"));
    await git(worktree, "add", "fresh.txt");
    await staged;

    // Committed by the agent, say: everything is clean again.
    const clean = until(
      (status) =>
        status.staged.length === 0 &&
        status.unstaged.length === 0 &&
        status.conflicted.length === 0,
    );
    await git(worktree, "commit", "-m", "Fresh");
    await clean;
    expect(statuses.length).toBeGreaterThanOrEqual(3);
    abort.abort();
    await reading;
  } finally {
    abort.abort();
    close();
  }
});
