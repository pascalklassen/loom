// Reading and saving a checkout's files over the wire (plan phase 8, the
// Files panel and editing): the tree of a Workspace's Worktree or a Project's
// main checkout, one file's content, and saving a draft into a Worktree. A
// path outside the checkout, a save over a file that changed since, and a save
// into a main checkout are refused with codes.

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { workspaceRefusalData, type Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let repo: string;
let worktrees: string;
let outside: string;
let projectId: string;
beforeAll(async () => {
  repo = await makeRepo("readable");
  mkdirSync(join(repo, "src", "audio"), { recursive: true });
  writeFileSync(join(repo, "README.md"), "# Readable\n");
  writeFileSync(join(repo, "src", "audio", "crossfade.ts"), "export const fade = 4;\n");
  writeFileSync(join(repo, "logo.bin"), Buffer.from([0x89, 0x50, 0x00, 0x01]));
  writeFileSync(join(repo, ".gitignore"), "dist/\n");
  await runGit(["add", "-A"], { cwd: repo, kind: "write" });
  await runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", "commit", "-m", "Files"], {
    cwd: repo,
    kind: "write",
  });
  // Neither of these is part of the tree: an ignored build output and a new file.
  mkdirSync(join(repo, "dist"));
  writeFileSync(join(repo, "dist", "bundle.js"), "built();\n");
  writeFileSync(join(repo, "notes.txt"), "not committed yet\n");
  outside = mkdtempSync(join(tmpdir(), "loom-outside-"));
  writeFileSync(join(outside, "secret.txt"), "not yours\n");
  worktrees = mkdtempSync(join(tmpdir(), "loom-wire-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
  const { client, close } = await connectClient(server);
  projectId = (await client.project.add({ path: repo })).id;
  close();
});
afterAll(async () => {
  await server?.stop();
  for (const dir of [repo && dirname(repo), worktrees, outside]) {
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

test("a Project's main checkout lists its files, ignored ones left out", async () => {
  const { client, close } = await connectClient(server);
  try {
    const tree = await client.files.tree({ checkout: { projectId } });
    expect(tree.paths).toEqual([
      ".gitignore",
      "README.md",
      "logo.bin",
      "notes.txt",
      "src/audio/crossfade.ts",
    ]);
  } finally {
    close();
  }
});

test("a file of the main checkout reads with its content and a hash of it", async () => {
  const { client, close } = await connectClient(server);
  try {
    const file = await client.files.read({
      checkout: { projectId },
      path: "src/audio/crossfade.ts",
    });
    expect(file).toMatchObject({
      path: "src/audio/crossfade.ts",
      content: "export const fade = 4;\n",
      unshown: null,
      hash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    const binary = await client.files.read({ checkout: { projectId }, path: "logo.bin" });
    expect(binary).toMatchObject({ content: null, unshown: "binary" });
  } finally {
    close();
  }
});

test("a path outside the checkout is refused with its code", async () => {
  const { client, close } = await connectClient(server);
  try {
    symlinkSync(outside, join(repo, "escape"), "junction");
    for (const path of ["../secret.txt", join(outside, "secret.txt"), "escape/secret.txt"]) {
      const refusal = await client.files
        .read({ checkout: { projectId }, path })
        .catch((error: unknown) => error);
      expect(refusal).toMatchObject({ code: "CONFLICT", message: expect.any(String) });
      expect(workspaceRefusalData.parse((refusal as { data: unknown }).data)).toEqual({
        reason: "outside-checkout",
      });
    }
  } finally {
    rmSync(join(repo, "escape"), { recursive: true, force: true });
    close();
  }
});

test("a missing file reads as deleted, and a folder is not found", async () => {
  const { client, close } = await connectClient(server);
  try {
    const missing = await client.files.read({ checkout: { projectId }, path: "nowhere.ts" });
    expect(missing).toEqual({ path: "nowhere.ts", content: null, unshown: "deleted", hash: null });
    const folder = await client.files
      .read({ checkout: { projectId }, path: "src/audio" })
      .catch((error: unknown) => error);
    expect(folder).toMatchObject({ code: "NOT_FOUND" });
  } finally {
    close();
  }
});

test("a Workspace's Worktree lists and reads the files the agent wrote", async () => {
  const { client, close } = await connectClient(server);
  try {
    const created = await client.workspace.create({
      projectId,
      text: "write draft.md a first draft",
      permissionMode: "full-access",
    });
    const opened = await openWithFile(client, created.id, "draft.md");
    expect(opened.state).toBe("open");

    const tree = await client.files.tree({ checkout: { workspaceId: created.id } });
    expect(tree.paths).toContain("draft.md");
    expect(tree.paths).toContain("src/audio/crossfade.ts");
    expect(tree.paths).not.toContain("notes.txt");

    const file = await client.files.read({
      checkout: { workspaceId: created.id },
      path: "draft.md",
    });
    expect(file.content?.replaceAll("\r\n", "\n")).toBe("a first draft\n");
  } finally {
    close();
  }
});

test("saving a draft writes it into the Worktree and answers its new hash", async () => {
  const { client, close } = await connectClient(server);
  try {
    const workspace = await saveableWorkspace(client);
    const checkout = { workspaceId: workspace.id };
    const read = await client.files.read({ checkout, path: "README.md" });
    const saved = await client.files.save({
      checkout,
      path: "README.md",
      content: "# Readable, edited\n",
      base: read.hash,
    });
    const file = join(workspace.worktree!.path, "README.md");
    expect(readFileSync(file, "utf8")).toBe("# Readable, edited\n");
    expect(saved).toEqual({ hash: sha256("# Readable, edited\n") });
    expect(await client.files.read({ checkout, path: "README.md" })).toMatchObject({
      content: "# Readable, edited\n",
      hash: saved.hash,
    });

    // A draft of a file that is gone started from no file: saving it brings the file back.
    rmSync(file);
    await client.files.save({ checkout, path: "README.md", content: "# Back\n", base: null });
    expect(readFileSync(file, "utf8")).toBe("# Back\n");
  } finally {
    close();
  }
});

test("a save over a file that changed since its draft started is refused, and the file kept", async () => {
  const { client, close } = await connectClient(server);
  try {
    const workspace = await saveableWorkspace(client);
    const checkout = { workspaceId: workspace.id };
    const read = await client.files.read({ checkout, path: "src/audio/crossfade.ts" });
    const file = join(workspace.worktree!.path, "src", "audio", "crossfade.ts");
    writeFileSync(file, "export const fade = 8;\n");

    for (const base of [read.hash, null]) {
      const refusal = await client.files
        .save({ checkout, path: "src/audio/crossfade.ts", content: "mine\n", base })
        .catch((error: unknown) => error);
      expect(refusal).toMatchObject({ code: "CONFLICT", message: expect.any(String) });
      expect(workspaceRefusalData.parse((refusal as { data: unknown }).data)).toEqual({
        reason: "changed-on-disk",
      });
    }
    expect(readFileSync(file, "utf8")).toBe("export const fade = 8;\n");
  } finally {
    close();
  }
});

test("a Project's main checkout refuses a save, and stays as it was", async () => {
  const { client, close } = await connectClient(server);
  try {
    const read = await client.files.read({ checkout: { projectId }, path: "README.md" });
    const refusal = await client.files
      .save({ checkout: { projectId }, path: "README.md", content: "edited\n", base: read.hash })
      .catch((error: unknown) => error);
    expect(refusal).toMatchObject({ code: "CONFLICT", message: expect.any(String) });
    expect(workspaceRefusalData.parse((refusal as { data: unknown }).data)).toEqual({
      reason: "main-checkout",
    });
    expect(readFileSync(join(repo, "README.md"), "utf8")).toBe("# Readable\n");
  } finally {
    close();
  }
});

test("a save outside the Worktree is refused with its code", async () => {
  const { client, close } = await connectClient(server);
  try {
    const workspace = await saveableWorkspace(client);
    const refusal = await client.files
      .save({
        checkout: { workspaceId: workspace.id },
        path: "../escaped.txt",
        content: "out\n",
        base: null,
      })
      .catch((error: unknown) => error);
    expect(workspaceRefusalData.parse((refusal as { data: unknown }).data)).toEqual({
      reason: "outside-checkout",
    });
  } finally {
    close();
  }
});

test("a save through a link out of the Worktree is refused before any folder is made", async () => {
  const { client, close } = await connectClient(server);
  const workspace = await saveableWorkspace(client);
  const link = join(workspace.worktree!.path, "escape");
  try {
    symlinkSync(outside, link, "junction");
    const refusal = await client.files
      .save({
        checkout: { workspaceId: workspace.id },
        path: "escape/made/here.txt",
        content: "out\n",
        base: null,
      })
      .catch((error: unknown) => error);
    expect(workspaceRefusalData.parse((refusal as { data: unknown }).data)).toEqual({
      reason: "outside-checkout",
    });
    expect(existsSync(join(outside, "made"))).toBe(false);
  } finally {
    rmSync(link, { recursive: true, force: true });
    close();
  }
});

let saveable: Promise<Workspace> | undefined;

/** One open Workspace the save tests share; each touches its own file. */
function saveableWorkspace(
  client: Awaited<ReturnType<typeof connectClient>>["client"],
): Promise<Workspace> {
  saveable ??= (async () => {
    const created = await client.workspace.create({
      projectId,
      text: "write saved.md ready",
      permissionMode: "full-access",
    });
    return openWithFile(client, created.id, "saved.md");
  })();
  return saveable;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** Waits until the Workspace's agent has written `file`, then answers the Workspace. */
async function openWithFile(
  client: Awaited<ReturnType<typeof connectClient>>["client"],
  workspaceId: string,
  file: string,
): Promise<Workspace> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const tree = await client.files
      .tree({ checkout: { workspaceId } })
      .catch(() => ({ paths: [] as string[] }));
    if (tree.paths.includes(file)) {
      for await (const event of await client.workspace.subscribe({ workspaceId })) {
        if (event.type === "snapshot") return event.data.workspace;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`${file} never appeared in Workspace ${workspaceId}`);
}
