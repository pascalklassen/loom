// An image tab's bytes (plan phase 8, image tabs): `GET /files/image` serves an
// image of a checkout from the server's own origin, so the page's CSP needs no
// `data:` or `blob:` (docs/decisions/loopback-security.md, CSP widenings). It
// is guarded like `/rpc`, serves only images, and stays inside the checkout.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { imageUrl, type CheckoutRef, type Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** A 1×1 PNG. */
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>\n';

let server: SpawnedServer;
let repo: string;
let worktrees: string;
let outside: string;
let projectId: string;
beforeAll(async () => {
  repo = await makeRepo("pictured");
  mkdirSync(join(repo, "assets"), { recursive: true });
  writeFileSync(join(repo, "assets", "logo.png"), png);
  writeFileSync(join(repo, "assets", "mark.svg"), svg);
  writeFileSync(join(repo, "README.md"), "# Pictured\n");
  await runGit(["add", "-A"], { cwd: repo, kind: "write" });
  await runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", "commit", "-m", "Images"], {
    cwd: repo,
    kind: "write",
  });
  outside = mkdtempSync(join(tmpdir(), "loom-outside-"));
  writeFileSync(join(outside, "secret.png"), png);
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

/** The image as the signed-in window asks for it. */
function fetchImage(checkout: CheckoutRef, path: string, headers: Record<string, string> = {}) {
  return fetch(`${server.origin}${imageUrl(checkout, path)}`, {
    headers: { cookie: server.cookie, ...headers },
  });
}

test("an image of a Project's main checkout is served with its bytes and type", async () => {
  const response = await fetchImage({ projectId }, "assets/logo.png");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
});

test("an SVG is served sandboxed, so opened on its own it runs nothing", async () => {
  const response = await fetchImage({ projectId }, "assets/mark.svg");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/svg+xml");
  const policy = response.headers.get("content-security-policy") ?? "";
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("sandbox");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(await response.text()).toBe(svg);
});

test("an image of a Workspace's Worktree is served from the Worktree", async () => {
  const { client, close } = await connectClient(server);
  try {
    const created = await client.workspace.create({
      projectId,
      text: "write draft.md a first draft",
      permissionMode: "full-access",
    });
    await openWithFile(client, created.id, "draft.md");
    const response = await fetchImage({ workspaceId: created.id }, "assets/logo.png");
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(png);
  } finally {
    close();
  }
});

test("a file that isn't an image isn't served", async () => {
  const response = await fetchImage({ projectId }, "README.md");
  expect(response.status).toBe(415);
});

test("a path that leaves the checkout is refused", async () => {
  expect((await fetchImage({ projectId }, "../secret.png")).status).toBe(403);
  expect((await fetchImage({ projectId }, `${outside}/secret.png`)).status).toBe(403);
});

test("a missing image, an unknown Project or Workspace is not found", async () => {
  expect((await fetchImage({ projectId }, "assets/gone.png")).status).toBe(404);
  expect((await fetchImage({ projectId: "nope" }, "assets/logo.png")).status).toBe(404);
  expect((await fetchImage({ workspaceId: "nope" }, "assets/logo.png")).status).toBe(404);
});

test("without a credential nothing is served", async () => {
  const response = await fetch(`${server.origin}${imageUrl({ projectId }, "assets/logo.png")}`);
  expect(response.status).toBe(401);
});

/** Waits until the Workspace's agent has written `file`, so its Worktree is ready. */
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
  throw new Error(`${file} never appeared in workspace ${workspaceId}`);
}
