// What the server says once the person chose German: to them in German, and to Claude in
// English as before (docs/adr/0013-texts-by-name-in-two-files.md).

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { languageFile } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

const nowhere = "00000000-0000-4000-8000-000000000000";

let server: SpawnedServer;
let loom: WsClient;
const home = mkdtempSync(join(tmpdir(), "loom-german-"));
const folders = [home];
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake", "--worktree-root", join(home, "worktrees")], {
    home,
  });
  loom = await connectClient(server);
  await loom.client.settings.update({ language: "de-DE" });
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

test("why something was refused is told in German, and to Claude in English", async () => {
  await expect(loom.client.page.remove({ pageId: nowhere })).rejects.toThrow(
    `Es gibt keine Seite ${nowhere}`,
  );

  const path = await makeRepo("boot");
  folders.push(dirname(path));
  const project = await loom.client.project.add({ path, name: "Boot" });
  const chat = await AgentChat.start(loom, project.id);
  const read = await chat.calls("read", { page: `/pages/${nowhere}` });
  expect(read.isError).toBe(true);
  expect(read.text).toMatch(/^This chat sees no Page/);
});

test("the pages that stand before Loom's own are in German", async () => {
  const login = await rawRequest(server.port, { path: "/login" });
  expect(login.body).toContain('<html lang="de">');
  expect(login.body).toContain("Loom: Anmeldung");
  const app = await rawRequest(server.port, {
    path: "/",
    headers: { "sec-fetch-dest": "document" },
  });
  expect(app.status).toBe(401);
  expect(app.body).toContain('<html lang="de">');
});

test("a theme's file is told what is wrong with it in German", async () => {
  const themes = join(home, "loom", "themes");
  mkdirSync(themes, { recursive: true });
  writeFileSync(join(themes, "abend.json"), '{ "name": "Abend", "roundness": 40 }');
  writeFileSync(join(themes, "leer.json"), "");
  for await (const event of await loom.client.theme.list()) {
    if (event.type !== "snapshot") continue;
    expect(event.data).toMatchObject([
      { problems: [{ at: "roundness", message: "Nimm eine Anzahl Pixel von 0 bis 24." }] },
      { broken: { message: "Die Datei ist leer." } },
    ]);
    break;
  }
});

test("the language is noted beside the database, for when that can't be read", async () => {
  await vi.waitFor(() =>
    expect(readFileSync(join(server.dataDir, languageFile), "utf8").trim()).toBe("de-DE"),
  );
});
