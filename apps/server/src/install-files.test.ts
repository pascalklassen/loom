// The installable app's own files: the manifest, its icons and the service
// worker load without a credential, because a browser fetches the manifest
// without cookies. Nothing else does.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { rawRequest, spawnServer, type SpawnedServer } from "./testing/spawn-server.ts";
import { installFiles } from "./web.ts";

let server: SpawnedServer;
let webRoot: string;
beforeAll(async () => {
  webRoot = mkdtempSync(join(tmpdir(), "loom-web-root-"));
  for (const path of [
    ...installFiles,
    "/index.html",
    "/quick-note/index.html",
    "/icons/other.png",
    "/assets/app.js",
  ]) {
    mkdirSync(dirname(join(webRoot, path)), { recursive: true });
    writeFileSync(join(webRoot, path), path);
  }
  server = await spawnServer(["--web-root", webRoot]);
});
afterAll(async () => {
  await server?.stop();
  rmSync(webRoot, { recursive: true, force: true });
});

test.each(installFiles)("%s loads without a credential", async (path) => {
  const response = await rawRequest(server.port, { path });
  expect(response.status).toBe(200);
  expect(response.body).toBe(path);
  expect(response.headers["cache-control"]).toBe("no-cache");
});

test.each(["/manifest.webmanifest", "/quick-note/manifest.webmanifest"])(
  "%s has its own content type",
  async (path) => {
    const response = await rawRequest(server.port, { path });
    expect(response.headers["content-type"]).toBe("application/manifest+json");
  },
);

test("the Quick note's page is one of its own, and every other place is Loom's", async () => {
  const headers = { cookie: server.cookie };
  const at = async (path: string) => {
    const { body, headers: said } = await rawRequest(server.port, { path, headers });
    return said.location ?? body;
  };
  expect(await at("/quick-note/")).toBe("/quick-note/index.html");
  expect(await at("/quick-note")).toBe("/quick-note/");
  expect(await at("/quick-note/other")).toBe("/index.html");
  expect(await at("/projects/1")).toBe("/index.html");
});

test.each(["/", "/needs-you", "/quick-note/", "/index.html", "/icons/other.png", "/assets/app.js"])(
  "%s still needs one",
  async (path) => {
    expect((await rawRequest(server.port, { path })).status).toBe(401);
  },
);
