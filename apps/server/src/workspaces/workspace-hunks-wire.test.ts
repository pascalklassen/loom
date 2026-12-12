// Staging and unstaging single hunks over the wire (plan step 8.10): one hunk
// of several moves into the index, as `git diff --cached` and `git diff` show,
// and back out; a hunk whose diff is out of date is refused with a code.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { workspaceRefusalData, type DiffHunk, type Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

const identity = ["-c", "user.name=T", "-c", "user.email=t@t.invalid"];
const git = async (cwd: string, ...args: string[]) =>
  (await runGit([...identity, ...args], { cwd, kind: "write" })).stdout;

const tenLines = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
/** Lines 2 and 9 changed: two hunks with unchanged lines between them. */
const twoChanges = tenLines.replace("line 2\n", "line TWO\n").replace("line 9\n", "line NINE\n");

/** The hunk that changes line `n` into another line. */
const lineHunk = (n: number): DiffHunk => ({
  original: { start: n, end: n + 1 },
  modified: { start: n, end: n + 1 },
});

let server: SpawnedServer;
let repo: string;
let worktrees: string;
let projectId: string;
beforeAll(async () => {
  repo = await makeRepo("hunks");
  writeFileSync(join(repo, "notes.txt"), tenLines);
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

/** The lines a diff adds and removes, without its headers and context. */
async function changedLines(worktree: string, ...args: string[]): Promise<string[]> {
  const diff = await git(worktree, "diff", "--unified=0", ...args, "--", "notes.txt");
  return diff
    .replaceAll("\r\n", "\n")
    .split("\n")
    .filter((line) => /^[+-](?![+-])/.test(line));
}

test("staging one hunk of several takes only its lines; unstaging takes them back", async () => {
  const { client, close } = await connectClient(server);
  try {
    const { id: workspaceId, path: worktree } = await openWorkspace(client);
    writeFileSync(join(worktree, "notes.txt"), twoChanges);

    const unstaged = await client.git.diff({ workspaceId, path: "notes.txt", side: "unstaged" });
    const status = await client.git.stageHunk({
      workspaceId,
      path: "notes.txt",
      hunk: lineHunk(2),
      diffHash: unstaged.hash,
    });
    expect(await changedLines(worktree, "--cached")).toEqual(["-line 2", "+line TWO"]);
    expect(await changedLines(worktree)).toEqual(["-line 9", "+line NINE"]);
    // The file is on both lists now, one change on each.
    expect(status.staged).toMatchObject([{ path: "notes.txt", additions: 1, deletions: 1 }]);
    expect(status.unstaged).toMatchObject([{ path: "notes.txt", additions: 1, deletions: 1 }]);

    const staged = await client.git.diff({ workspaceId, path: "notes.txt", side: "staged" });
    const after = await client.git.unstageHunk({
      workspaceId,
      path: "notes.txt",
      hunk: lineHunk(2),
      diffHash: staged.hash,
    });
    expect(await changedLines(worktree, "--cached")).toEqual([]);
    expect(await changedLines(worktree)).toEqual(["-line 2", "+line TWO", "-line 9", "+line NINE"]);
    expect(after.staged).toEqual([]);
  } finally {
    close();
  }
});

test("a hunk of a diff that is out of date is refused, and nothing is staged", async () => {
  const { client, close } = await connectClient(server);
  try {
    const { id: workspaceId, path: worktree } = await openWorkspace(client);
    writeFileSync(join(worktree, "notes.txt"), twoChanges);
    const unstaged = await client.git.diff({ workspaceId, path: "notes.txt", side: "unstaged" });
    // The agent edits the file again before the person stages.
    writeFileSync(join(worktree, "notes.txt"), `line 0\n${twoChanges}`);

    const refusal = await client.git
      .stageHunk({ workspaceId, path: "notes.txt", hunk: lineHunk(2), diffHash: unstaged.hash })
      .catch((error: unknown) => error);
    expect(refusal).toMatchObject({ code: "CONFLICT" });
    expect(workspaceRefusalData.parse((refusal as { data: unknown }).data)).toEqual({
      reason: "stale-hunk",
    });
    expect(await changedLines(worktree, "--cached")).toEqual([]);
  } finally {
    close();
  }
});
