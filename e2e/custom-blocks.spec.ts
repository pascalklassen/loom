// A Custom block that Claude makes, at work in the desktop app: its own code draws it, and
// draws it anew as Claude changes that (docs/adr/0016-a-custom-block-runs-in-a-locked-frame.md).

import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { serverFile, serverFileName } from "../packages/contract/src/index.ts";
import { AgentChat } from "../apps/server/src/testing/fake-agent.ts";
import { connectClient } from "../apps/server/src/testing/ws-client.ts";
import { addProject, expect, sidebar, startChat, test, treeRow } from "./fixtures.ts";

const code = `<button>Beds</button> <output>0</output>
<script>
  const shown = document.querySelector("output");
  document.querySelector("button").onclick = () => (shown.value = Number(shown.value) + 1);
</script>`;

test("a Custom block Claude makes runs, and starts anew once Claude changes it", async ({
  window,
  repo,
}) => {
  const path = await repo("garden");
  await addProject(window, path);
  const pages = [{ title: "Counter", block: true, text: `\`\`\`html\n${code}\n\`\`\`` }];
  const create = `loom create ${JSON.stringify({ pages })}`;
  await startChat(window, basename(path), create);

  await treeRow(await sidebar(window), "Counter").click();
  const block = window.frameLocator('iframe[title="Counter"]');
  await block.getByRole("button", { name: "Beds" }).click();
  await expect(block.getByRole("status")).toHaveText("1");
  // The keys of Loom's go on working from inside it.
  await window.keyboard.press("ControlOrMeta+k");
  await expect(window.getByRole("dialog")).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(window.getByRole("dialog")).toBeHidden();

  const page = `/pages/${new URL(window.url()).pathname.split("/").at(-1)}`;
  const edits = [{ page, passages: [{ old: "+ 1)", new: "+ 5)" }] }];
  // The same chat knows what it wrote; a new one reads it first.
  await startChat(
    window,
    basename(path),
    `loom read ${JSON.stringify({ page })}\nloom edit ${JSON.stringify({ edits })}`,
  );
  await treeRow(await sidebar(window), "Counter").click();
  await block.getByRole("button", { name: "Beds" }).click();
  await expect(block.getByRole("status")).toHaveText("5");
});

test("Claude looks at a Custom block it made: pictures of it, and what failed in its code", async ({
  app,
  userData,
  window,
}) => {
  await expect(window.getByRole("navigation").first()).toBeVisible();
  const { port, secret } = serverFile.parse(
    JSON.parse(readFileSync(join(userData, serverFileName), "utf8")),
  );
  const loom = await connectClient({
    port,
    origin: `http://127.0.0.1:${port}`,
    cookie: `loom_session_${port}=${secret}`,
  });
  try {
    const { id } = await loom.client.project.add({ name: "Garden" });
    const chat = await AgentChat.start(loom, id);
    const text = "```html\n<h2>Beds</h2><script>\nnull.map(String);\n</script>\n```";
    const made = await chat.calls("create", { pages: [{ title: "Beds", block: true, text }] });
    const looked = await chat.calls("read", { page: made.pages![0]!.id, look: true });
    expect(looked.text).toContain("in light, 900 pixels wide; in dark");
    expect(looked.text).toContain("Cannot read properties of null (reading 'map') (line 2)");
    expect(looked.text.match(/\[image\]/g)).toHaveLength(3);
  } finally {
    loom.close();
  }
  // The windows it was drawn in are gone again.
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});
