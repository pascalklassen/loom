// A Custom block that Claude makes, at work in the desktop app: its own code draws it, and
// draws it anew as Claude changes that (docs/adr/0016-a-custom-block-runs-in-a-locked-frame.md).

import { basename } from "node:path";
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
