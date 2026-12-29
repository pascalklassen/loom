// A Database: made and filled by the person, then by Claude, whose turn can be undone.

import { expect, newProject, sidebar, startChat, test, treeRow } from "./fixtures.ts";

test("a Database takes rows from the person and from Claude, whose turn is undone", async ({
  window,
}) => {
  const dialog = await newProject(window);
  await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill("Garden");
  await dialog.getByRole("button", { name: "Create Project" }).click();
  const nav = await sidebar(window);
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Database" }).click();
  const title = window.getByRole("textbox", { name: "Page title" });
  await expect(title).toBeFocused();
  await window.keyboard.type("Jobs");
  await expect(treeRow(nav, "Jobs")).toBeVisible();

  const main = window.getByRole("main");
  for (const [name, type] of [
    ["Who", "Text"],
    ["Hours", "Number"],
  ] as const) {
    await main.getByRole("button", { name: "Add a Property" }).click();
    await window.keyboard.type(name);
    await window.getByRole("dialog").getByRole("button", { name: type }).click();
    await expect(main.getByRole("button", { name, exact: true })).toBeFocused();
  }
  // From New over the title to its values, by the keyboard alone.
  await main.getByRole("button", { name: "New row" }).click();
  await window.keyboard.type("Mend the fence");
  await window.keyboard.press("Tab");
  await expect(main.getByRole("textbox", { name: "Who of Mend the fence" })).toBeFocused();
  await window.keyboard.type("Kim");
  await window.keyboard.press("Tab");
  await window.keyboard.type("3");
  await window.keyboard.press("Enter");
  const row = (name: string) =>
    main.getByRole("row").filter({ has: window.getByRole("link", { name, exact: true }) });
  await expect(row("Mend the fence")).toContainText("Kim");
  await expect(row("Mend the fence").getByRole("button", { name: /^Hours/ })).toHaveText("3");
  const jobs = new URL(window.url()).pathname;
  await main.getByRole("link", { name: "Mend the fence" }).click();
  await expect(title).toHaveValue("Mend the fence");
  const fence = new URL(window.url()).pathname;

  await startChat(
    window,
    "Garden",
    [
      `loom read ${JSON.stringify({ page: jobs })}`,
      `loom create ${JSON.stringify({
        pages: [
          { title: "Turn the compost", in: jobs, values: { Who: "Robin", Hours: 1 } },
          { title: "Lay the path", in: jobs, values: { Hours: 12 } },
        ],
      })}`,
      `loom edit ${JSON.stringify({ edits: [{ page: fence, values: { Who: "Robin" } }] })}`,
      `loom find ${JSON.stringify({ in: jobs, where: [{ property: "Who", is: "Robin" }] })}`,
    ].join("\n"),
  );
  const summary = window.getByRole("group", { name: "Changed in this turn" });
  await expect(summary).toContainText("3 changed rows");
  await expect(summary).toContainText("Jobs");
  await expect(
    window.getByRole("button", { name: "Looked through the Pages in Jobs 2 found" }),
  ).toBeVisible();

  await treeRow(nav, "Jobs").click();
  await expect(row("Turn the compost")).toContainText("Robin");
  await expect(row("Mend the fence")).toContainText("Robin");
  await window.goBack();
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await expect(row("Mend the fence")).toContainText("Kim");
  await expect(row("Turn the compost")).toHaveCount(0);
  await window.reload();
  await expect(row("Mend the fence")).toContainText("Kim");
});
