// A Worktree's files changing on disk reach the wire (plan step 8.7): while a
// Workspace has a subscriber, files written from outside the server arrive on
// `workspace.subscribe` as created, changed and deleted, by path. Files git
// ignores, and the temp files atomic writes leave for a moment, never do.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { FileChange, Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let repo: string;
let worktrees: string;
let projectId: string;
beforeAll(async () => {
  repo = await makeRepo("watched");
  writeFileSync(join(repo, "README.md"), "# Watched\n");
  writeFileSync(join(repo, "old.txt"), "going soon\n");
  writeFileSync(join(repo, ".gitignore"), "dist/\n*.log\n");
  await runGit(["add", "-A"], { cwd: repo, kind: "write" });
  await runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", "commit", "-m", "Files"], {
    cwd: repo,
    kind: "write",
  });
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

test("files written from outside the server arrive on the Workspace's stream", async () => {
  const { client, close } = await connectClient(server);
  let events: AsyncIterator<{ type: string; data: unknown }> | undefined;
  try {
    const created = await client.workspace.create({ projectId, text: "hello" });
    events = (await client.workspace.subscribe({ workspaceId: created.id }))[
      Symbol.asyncIterator
    ]();
    const stream = changesOf(events);
    const worktree = (await stream.open()).worktree!.path;
    // The watch starts as the stream does; touch a file until it reports.
    await stream.watching(() => writeFileSync(join(worktree, "probe.txt"), String(Date.now())));

    // Written by something other than the server: the person's editor, a build.
    mkdirSync(join(worktree, "src"));
    writeFileSync(join(worktree, "src", "new.ts"), "export const fresh = 1;\n");
    expect(await stream.until("src/new.ts")).toEqual({ kind: "created", path: "src/new.ts" });

    writeFileSync(join(worktree, "README.md"), "# Watched, and changed\n");
    expect(await stream.until("README.md")).toEqual({ kind: "changed", path: "README.md" });

    // Ignored by git, and an atomic write's temp file: neither is sent.
    mkdirSync(join(worktree, "dist"));
    writeFileSync(join(worktree, "dist", "bundle.js"), "built();\n");
    writeFileSync(join(worktree, "debug.log"), "noise\n");
    writeFileSync(join(worktree, ".notes.md.0123456789ab.tmp"), "half\n");
    rmSync(join(worktree, "old.txt"));
    expect(await stream.until("old.txt")).toEqual({ kind: "deleted", path: "old.txt" });
    expect(stream.seen()).not.toContainEqual(
      expect.objectContaining({ path: expect.stringMatching(/dist|debug\.log|\.tmp$/) }),
    );
  } finally {
    await events?.return?.();
    close();
  }
});

/** When a wait on the stream gives up. */
const deadline = () => Date.now() + 15_000;

/**
 * Reads a Workspace's stream: `open()` waits until it is open, `watching(touch)`
 * touches a file until its watch reports, `until(path)` waits until a change to
 * `path` arrives.
 */
function changesOf(events: AsyncIterator<{ type: string; data: unknown }>) {
  const changes: FileChange[] = [];
  let pending: Promise<IteratorResult<{ type: string; data: unknown }>> | null = null;
  /** The next event, or null after `ms`; an event that comes later isn't lost. */
  const next = async (ms = 15_000) => {
    pending ??= events.next();
    const result = await Promise.race([
      pending,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
    ]);
    if (result === null) return null;
    pending = null;
    if (result.done) throw new Error("The stream ended");
    const data = result.value.data as { type?: string; changes?: FileChange[] };
    if (result.value.type === "delta" && data.type === "files") changes.push(...data.changes!);
    return result.value;
  };
  return {
    async open(): Promise<Workspace> {
      for (const end = deadline(); Date.now() < end;) {
        const data = (await next())?.data as { workspace?: Workspace } | undefined;
        if (data?.workspace?.state === "open") return data.workspace;
      }
      throw new Error("The workspace never opened");
    },
    async watching(touch: () => void): Promise<void> {
      for (const end = deadline(); Date.now() < end;) {
        touch();
        const settled = Date.now() + 500;
        while (changes.length === 0 && Date.now() < settled) await next(settled - Date.now());
        if (changes.length > 0) return;
      }
      throw new Error("The watch never reported");
    },
    async until(path: string): Promise<FileChange> {
      for (const end = deadline(); Date.now() < end;) {
        const found = changes.find((change) => change.path === path);
        if (found) return found;
        await next(end - Date.now());
      }
      throw new Error(`No change to ${path} arrived`);
    },
    seen: () => changes,
  };
}
