// A Database: made and filled by the person, then by Claude, whose turn can be undone.
// Then one with Tasks, whose statuses and links the person and Claude set up, and one
// seen in several Views, one on a board, and one in a Page's text.

import type { Page } from "@playwright/test";
import {
  addDatabase,
  addPlainProject,
  emptyDatabase,
  expect,
  openBrowserTab,
  pickInRow,
  startChat,
  test,
  topBar,
  treeRow,
} from "./fixtures.ts";

/** "Open" at its title would open it beside the list. */
async function openAsPage(window: Page, title: string): Promise<void> {
  const main = window.getByRole("main");
  await main.getByRole("link", { name: title, exact: true }).hover();
  await main.getByRole("button", { name: `More for ${title}` }).click();
  await window.getByRole("menuitem", { name: "Open as a page" }).click();
}

/** A window of the app keeps the steps of each of its tabs itself, so the browser's own Back leads nowhere. */
const stepBack = (window: Page) =>
  window.getByRole("button", { name: "Back", exact: true }).click();

/** What New opened, typed and closed. */
async function typeInNewRow(window: Page, title: string): Promise<void> {
  const field = window.getByLabel("Row", { exact: true }).getByLabel("Page title");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await window.keyboard.type(title);
  await window.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
}

test("New opens a row, which goes again unless something is written in it", async ({ window }) => {
  await addPlainProject(window, "Garden");
  await addDatabase(window, "Jobs");
  const main = window.getByRole("main");
  const add = main.getByRole("button", { name: "New row" });
  await expect(main.getByText("No rows yet.")).toBeVisible();
  await add.click();
  await expect(main.getByRole("link", { name: "Untitled" })).toBeVisible();
  await typeInNewRow(window, "");
  await expect(main.getByText("No rows yet.")).toBeVisible();
  await expect(add).toBeFocused();

  // On its own page and back it is still the same new one.
  await add.click();
  await window.getByRole("link", { name: "Open Untitled as a page" }).click();
  await expect(topBar(window).getByRole("button", { name: "More for Untitled" })).toBeVisible();
  await expect(main.getByRole("textbox", { name: "Page title" })).toBeFocused();
  await stepBack(window);
  await typeInNewRow(window, "");
  await expect(main.getByText("No rows yet.")).toBeVisible();

  // The last letters are still on their way as it closes.
  await add.click();
  await typeInNewRow(window, "Mend the fence");
  await expect(main.getByRole("link", { name: "Mend the fence" })).toBeFocused();
  // One of its values alone keeps it too.
  await main.getByRole("button", { name: "Add a Property" }).click();
  await window.keyboard.type("Done");
  await window.getByRole("dialog").getByRole("button", { name: "Checkbox" }).click();
  await add.click();
  const row = window.getByLabel("Row", { exact: true });
  await expect(row.getByLabel("Page title")).toBeFocused();
  await row.getByRole("checkbox", { name: /^Done/ }).click();
  await window.keyboard.press("Escape");
  await expect(row).toHaveCount(0);
  await window.reload();
  await expect(main.getByRole("rowheader").getByRole("link")).toHaveText([
    "Untitled",
    "Mend the fence",
  ]);
});

test("a Database takes rows from the person and from Claude, whose turn is undone", async ({
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  const jobs = await addDatabase(window, "Jobs");

  const main = window.getByRole("main");
  for (const [name, type] of [
    ["Who", "Text"],
    ["Hours", "Number"],
  ] as const) {
    await main.getByRole("button", { name: "Add a Property" }).click();
    await window.keyboard.type(name);
    await window.getByRole("dialog").getByRole("button", { name: type }).click();
    if (type === "Number") {
      // It goes on to how the number looks, which can stay as it is.
      const setup = window.getByRole("dialog", { name: "Property" });
      await expect(setup.getByRole("button", { name: "Looks like: Plain number" })).toBeVisible();
      await window.keyboard.press("Escape");
    }
    await expect(main.getByRole("button", { name, exact: true })).toBeFocused();
  }
  // From the line under the rows over the title to its values, by the keyboard alone.
  await main.getByRole("button", { name: "Add a row" }).click();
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
  // Its title too is changed where it stands, and Ctrl+Z takes that back.
  await main.getByRole("link", { name: "Mend the fence", exact: true }).click();
  await window.keyboard.type("Mend the gate");
  await window.keyboard.press("Enter");
  await expect(main.getByRole("link", { name: "Mend the gate", exact: true })).toBeFocused();
  await window.keyboard.press("ControlOrMeta+z");
  await expect(row("Mend the fence")).toContainText("Kim");
  await openAsPage(window, "Mend the fence");
  await expect(window.getByRole("textbox", { name: "Page title" })).toHaveValue("Mend the fence");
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
  await window.getByRole("button", { name: "Read 1 Page and searched Pages once" }).click();
  await expect(
    window.getByRole("button", { name: "Looked through the Pages in Jobs 2 found" }),
  ).toBeVisible();

  await treeRow(nav, "Jobs").click();
  await expect(row("Turn the compost")).toContainText("Robin");
  await expect(row("Mend the fence")).toContainText("Robin");
  await stepBack(window);
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await expect(row("Mend the fence")).toContainText("Kim");
  await expect(row("Turn the compost")).toHaveCount(0);
  await window.reload();
  await expect(row("Mend the fence")).toContainText("Kim");
});

test("several rows are changed, moved and deleted in one act each, which comes back in one", async ({
  window,
}) => {
  await addPlainProject(window, "Garden");
  await addDatabase(window, "Old jobs");
  await addDatabase(window, "Jobs");
  const main = window.getByRole("main");
  await main.getByRole("button", { name: "Add a Property" }).click();
  await window.keyboard.type("Who");
  await window.getByRole("dialog").getByRole("button", { name: "Text" }).click();
  await main.getByRole("button", { name: "Add a row" }).click();
  for (const title of ["Fence", "Gate", "Path", "Shed"]) {
    await window.keyboard.type(title);
    await window.keyboard.press("Enter");
    await expect(main.getByRole("link", { name: title, exact: true })).toBeVisible();
  }
  await window.keyboard.press("Escape");
  const link = (name: string) => main.getByRole("link", { name, exact: true });
  const row = (name: string) =>
    main.getByRole("row").filter({ has: window.getByRole("link", { name, exact: true }) });
  const bar = main.getByRole("group", { name: "Selected rows" });

  await row("Fence").hover();
  await main.getByRole("checkbox", { name: "Select Fence" }).click();
  await link("Path").click({ modifiers: ["Shift"] });
  await expect(bar.getByRole("status")).toHaveText("3 rows selected");
  await bar.getByRole("button", { name: "Change" }).click();
  await window.getByRole("menuitem", { name: "Who" }).click();
  // The menu closes first: what is typed before then goes nowhere.
  await expect(window.getByRole("textbox", { name: "Who of 3 rows" })).toBeFocused();
  await window.keyboard.type("Kim");
  await window.keyboard.press("Enter");
  await window.keyboard.press("Enter");
  for (const name of ["Fence", "Gate", "Path"]) await expect(row(name)).toContainText("Kim");
  await expect(row("Shed")).not.toContainText("Kim");

  await link("Path").click();
  await bar.getByRole("button", { name: "Delete" }).click();
  await expect(link("Fence")).toBeHidden();
  await expect(link("Gate")).toBeHidden();
  await expect(link("Path")).toBeFocused();
  await window.keyboard.press("ControlOrMeta+z");
  await expect(row("Fence")).toContainText("Kim");
  await expect(row("Gate")).toContainText("Kim");
  await window.keyboard.press("ControlOrMeta+z");
  await expect(row("Gate")).not.toContainText("Kim");

  await link("Gate").focus();
  await window.keyboard.press("Space");
  await link("Shed").click();
  await bar.getByRole("button", { name: "Move to…" }).click();
  await window.keyboard.type("Old jobs");
  await window.getByRole("option", { name: /^Old jobs/ }).click();
  await expect(link("Gate")).toBeHidden();
  await window
    .getByRole("listitem")
    .filter({ hasText: "Moved 2 rows" })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(link("Gate")).toBeVisible();
  await expect(link("Shed")).toBeVisible();
});

test("cells are picked, copied, pasted and filled, in a Database and in a Page's text", async ({
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  await addDatabase(window, "Jobs");
  const main = window.getByRole("main");
  for (const [name, type] of [
    ["Who", "Text"],
    ["Hours", "Number"],
  ] as const) {
    await main.getByRole("button", { name: "Add a Property" }).click();
    await window.keyboard.type(name);
    await window.getByRole("dialog").getByRole("button", { name: type }).click();
    if (type === "Number") {
      const setup = window.getByRole("dialog", { name: "Property" });
      await expect(setup.getByRole("button", { name: "Looks like: Plain number" })).toBeVisible();
      await window.keyboard.press("Escape");
    }
    await expect(main.getByRole("button", { name, exact: true })).toBeFocused();
  }
  const link = (name: string) => main.getByRole("link", { name, exact: true });
  const row = (name: string) =>
    main.getByRole("row").filter({ has: window.getByRole("link", { name, exact: true }) });
  const bar = main.getByRole("group", { name: "Selected cells" });
  await main.getByRole("button", { name: "Add a row" }).click();
  for (const title of ["Fence", "Gate", "Path"]) {
    await window.keyboard.type(title);
    await window.keyboard.press("Enter");
    await expect(link(title)).toBeVisible();
  }
  await window.keyboard.press("Escape");

  // By the arrow keys to a cell, and typed right into it.
  await link("Fence").focus();
  await window.keyboard.press("ArrowRight");
  await window.keyboard.type("Kim");
  await window.keyboard.press("Enter");
  await expect(row("Fence")).toContainText("Kim");
  await window.keyboard.press("ArrowRight");
  await window.keyboard.type("6");
  await window.keyboard.press("Enter");
  await expect(row("Fence")).toContainText("6");

  // Both go down to the last row in one act.
  await window.keyboard.press("Shift+ArrowLeft");
  await window.keyboard.press("Shift+ArrowDown");
  await window.keyboard.press("Shift+ArrowDown");
  await expect(bar.getByRole("status")).toHaveText("6 cells selected");
  await window.keyboard.press("ControlOrMeta+d");
  for (const name of ["Gate", "Path"]) await expect(row(name)).toContainText("Kim6");
  await window.keyboard.press("ControlOrMeta+z");
  for (const name of ["Gate", "Path"]) await expect(row(name)).not.toContainText("Kim");

  // Drawn with the mouse, copied, and pasted under the last row, which makes one.
  const cellOf = (name: string, at: number) => row(name).getByRole("cell").nth(at);
  await window.keyboard.press("Escape");
  await link("Fence").focus();
  await window.keyboard.press("Shift+ArrowRight");
  await window.keyboard.press("Shift+ArrowRight");
  await window.keyboard.press("Shift+ArrowDown");
  await expect(bar.getByRole("status")).toHaveText("6 cells selected");
  await window.keyboard.press("ControlOrMeta+c");
  await window.keyboard.press("Escape");
  await link("Path").focus();
  await window.keyboard.press("ControlOrMeta+v");
  await expect(link("Path")).toHaveCount(0);
  await expect(link("Fence")).toHaveCount(2);
  await expect(link("Gate")).toHaveCount(2);
  await window.keyboard.press("ControlOrMeta+z");
  await expect(link("Path")).toBeVisible();
  await expect(link("Gate")).toHaveCount(1);

  // In a Page's text, where the text has the clipboard otherwise.
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Page" }).click();
  await expect(window.getByRole("textbox", { name: "Page title" })).toBeFocused();
  await window.keyboard.type("Spec\nWhat there is to do\n");
  await window.keyboard.type("/view");
  await expect(window.getByRole("listbox", { name: "Add a block" })).toBeVisible();
  await window.keyboard.press("Enter");
  await window.keyboard.type("Jobs");
  await window.getByRole("option", { name: /^Jobs/ }).click();
  await expect(link("Fence")).toBeVisible();
  const from = (await cellOf("Fence", 0).boundingBox())!;
  const to = (await cellOf("Fence", 1).boundingBox())!;
  await window.mouse.move(from.x + 20, from.y + from.height / 2);
  await window.mouse.down();
  await window.mouse.move(to.x + to.width - 6, to.y + to.height / 2, { steps: 4 });
  await window.mouse.up();
  await expect(bar.getByRole("status")).toHaveText("2 cells selected");
  await window.keyboard.press("ControlOrMeta+x");
  await expect(row("Fence")).not.toContainText("Kim");
  await cellOf("Path", 0).getByRole("button").focus();
  await window.keyboard.press("ControlOrMeta+v");
  await expect(row("Path")).toContainText("Kim6");
  await expect(window.getByRole("textbox", { name: "Text" })).toContainText("What there is to do");
  // At a cell the Undo is the Database's: the text keeps its View.
  await window.keyboard.press("ControlOrMeta+z");
  await expect(row("Path")).not.toContainText("Kim");
  await window.keyboard.press("ControlOrMeta+z");
  await expect(row("Fence")).toContainText("Kim6");
  await window.keyboard.press("ControlOrMeta+Shift+z");
  await expect(row("Fence")).not.toContainText("Kim");
});

test("rows are Tasks once a Database has a Status, and their links count as links", async ({
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  const title = window.getByRole("textbox", { name: "Page title" });
  for (const [kind, name] of [
    ["Page", "Plan of the beds"],
    ["Database", "Jobs"],
  ] as const) {
    await nav.getByRole("button", { name: "New", exact: true }).click();
    if (kind === "Database") await emptyDatabase(window);
    else await window.getByRole("menuitem", { name: kind, exact: true }).click();
    await expect(title).toBeFocused();
    await window.keyboard.type(name);
    await expect(treeRow(nav, name)).toBeVisible();
  }
  const jobs = new URL(window.url()).pathname;
  const main = window.getByRole("main");
  await main.getByRole("button", { name: "Add a row" }).click();
  await window.keyboard.type("Mend the fence");
  await window.keyboard.press("Enter");
  const row = (name: string) =>
    main.getByRole("row").filter({ has: window.getByRole("link", { name, exact: true }) });
  await expect(row("Mend the fence")).toBeVisible();

  // A Status goes on to its values, and the row that was there has the first.
  const add = async (name: string, type: RegExp) => {
    await main.getByRole("button", { name: "Add a Property" }).click();
    await window.keyboard.type(name);
    await window.getByRole("dialog").getByRole("button", { name: type }).click();
  };
  await add("State", /^Status/);
  const setup = window.getByRole("dialog", { name: "Property" });
  await setup.getByRole("textbox", { name: "New status under To do" }).click();
  await window.keyboard.type("Waiting");
  await window.keyboard.press("Enter");
  await expect(setup.getByRole("textbox", { name: "Name of Waiting" })).toBeVisible();
  await window.keyboard.press("Escape");
  const stateOf = (name: string) => main.getByRole("button", { name: `State of ${name}` });
  await stateOf("Mend the fence").click();
  await window.keyboard.type("Wait");
  await window.keyboard.press("Enter");
  await expect(stateOf("Mend the fence")).toHaveText("Waiting");

  // A status that goes leaves its Tasks to the first of its part, until Undo.
  await main.getByRole("button", { name: "State", exact: true }).click();
  await window.getByRole("menuitem", { name: "Edit" }).click();
  await setup.getByRole("button", { name: "More for Waiting" }).click();
  await window.getByRole("menuitem", { name: "Delete" }).click();
  await window
    .getByRole("listitem")
    .filter({ hasText: "Waiting is deleted. Its Task moved to To do." })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(setup.getByRole("textbox", { name: "Name of Waiting" })).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(stateOf("Mend the fence")).toHaveText("Waiting");

  // A Page linked from a row knows of it.
  await add("Plans", /^Pages/);
  await expect(setup.getByRole("checkbox", { name: "Only one Page" })).toBeVisible();
  await window.keyboard.press("Escape");
  await main.getByRole("button", { name: "Plans of Mend the fence" }).click();
  await window.keyboard.type("Plan of");
  await window
    .getByRole("option", { name: /Plan of the beds/ })
    .first()
    .click();
  await window.keyboard.press("Escape");
  await expect(row("Mend the fence")).toContainText("Plan of the beds");
  await treeRow(nav, "Plan of the beds").click();
  await main.getByText("Linked from 1 Page").click();
  await expect(main.getByRole("link", { name: /Mend the fence/ })).toBeVisible();

  // Claude renames a status, brings a Choice and fills both in, all in one turn.
  await startChat(
    window,
    "Garden",
    [
      `loom read ${JSON.stringify({ page: jobs })}`,
      `loom change_database ${JSON.stringify({
        database: jobs,
        add: [{ name: "Size", type: "choice", choices: ["Small", "Large"] }],
        change: [{ property: "State", choices: [{ choice: "Waiting", name: "On hold" }] }],
      })}`,
      `loom create ${JSON.stringify({
        pages: [
          { title: "Lay the path", in: jobs, values: { Size: "Large", State: "On hold" } },
          { title: "Water the beans", in: jobs },
        ],
      })}`,
    ].join("\n"),
  );
  const summary = window.getByRole("group", { name: "Changed in this turn" });
  await expect(summary).toContainText("Jobs");
  await treeRow(nav, "Jobs").click();
  await expect(row("Lay the path")).toContainText("Large");
  await expect(row("Lay the path")).toContainText("On hold");
  await expect(row("Water the beans")).toContainText("To do");
  await expect(row("Mend the fence")).toContainText("On hold");
  await stepBack(window);
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await expect(row("Mend the fence")).toContainText("Waiting");
  await expect(row("Lay the path")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Size", exact: true })).toHaveCount(0);
});

test("a Database is seen in several Views, which the person and Claude make", async ({
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  const jobs = await addDatabase(window, "Jobs");
  const main = window.getByRole("main");
  const titles = main.locator("[data-row-title]");
  for (const [name, type] of [
    ["Done", "Checkbox"],
    ["Who", "Text"],
  ] as const) {
    await main.getByRole("button", { name: "Add a Property" }).click();
    await window.keyboard.type(name);
    await window.getByRole("dialog").getByRole("button", { name: type }).click();
    await expect(main.getByRole("button", { name, exact: true })).toBeFocused();
  }
  for (const title of ["Mend the fence", "Water the beans", "Lay the path"]) {
    await main.getByRole("button", { name: "Add a row" }).click();
    await window.keyboard.type(title);
    await window.keyboard.press("Enter");
    // The next one waits for its title; without one it is over.
    await window.keyboard.press("Enter");
    await expect(main.getByRole("link", { name: title })).toBeFocused();
  }
  await expect(titles).toHaveText(["Mend the fence", "Water the beans", "Lay the path"]);

  // By hand: a row, then a column by its name, then how wide that is by its edge.
  const row = (name: string) =>
    main.getByRole("row").filter({ has: window.getByRole("link", { name, exact: true }) });
  await main
    .getByRole("link", { name: "Lay the path" })
    .dragTo(row("Mend the fence"), { targetPosition: { x: 60, y: 4 } });
  await expect(titles).toHaveText(["Lay the path", "Mend the fence", "Water the beans"]);
  const names = main.getByRole("group", { name: "Properties" });
  const who = names.getByRole("button", { name: "Who" });
  await who.dragTo(names.getByRole("button", { name: "Done" }), {
    targetPosition: { x: 4, y: 10 },
  });
  const head = names.getByRole("button");
  await expect(head).toHaveText(["Title", "Who", "Done", ""]);
  // It glides to its place first.
  const gliding = 'document.getAnimations().filter(({ id }) => id === "glide").length';
  await expect.poll(() => window.evaluate(gliding)).toBe(0);
  const { x, y, width, height } = (await who.boundingBox())!;
  await window.mouse.move(x + width + 2, y + height / 2);
  await window.mouse.down();
  await window.mouse.move(x + width + 92, y + height / 2, { steps: 4 });
  await window.mouse.up();
  await expect.poll(async () => Math.round((await who.boundingBox())!.width - width)).toBe(90);

  // Another View, for what is still to do.
  await main.getByRole("button", { name: "Add a View" }).click();
  await window.getByRole("menuitem", { name: "Table" }).click();
  await expect(window.getByRole("textbox", { name: "Name" })).toBeFocused();
  await window.keyboard.type("To do");
  await window.keyboard.press("Enter");
  await main.getByRole("button", { name: "Filter" }).click();
  const filter = window.getByRole("dialog", { name: "Filter" });
  await filter.getByRole("button", { name: "Add a condition", exact: true }).click();
  await window.getByRole("menuitem", { name: "Done" }).click();
  await filter.getByRole("button", { name: "What Done must be: is checked" }).click();
  await window.getByRole("menuitem", { name: "is not checked" }).click();
  await window.keyboard.press("Escape");
  await expect(titles).toHaveCount(3);
  // What is done stays until the person goes on to another row.
  await main.getByRole("checkbox", { name: "Done of Mend the fence" }).click();
  await expect(main.getByRole("checkbox", { name: "Done of Mend the fence" })).toBeChecked();
  await expect(titles).toHaveCount(3);
  await main.getByRole("button", { name: /^Who of Water the beans/ }).click();
  await expect(titles).toHaveText(["Lay the path", "Water the beans"]);
  await window.keyboard.press("Escape");
  await window.reload();
  await expect(main.getByRole("tab", { name: "To do" })).toHaveAttribute("aria-selected", "true");
  await expect(titles).toHaveText(["Lay the path", "Water the beans"]);
  await main.getByRole("tab", { name: "Table" }).click();
  await expect(titles).toHaveCount(3);

  await startChat(
    window,
    "Garden",
    [
      `loom read ${JSON.stringify({ page: jobs })}`,
      `loom change_database ${JSON.stringify({
        database: jobs,
        views: [
          {
            name: "Done",
            before: "Table",
            filters: [{ property: "Done", test: "ticked" }],
            shown: ["Who"],
          },
        ],
      })}`,
    ].join("\n"),
  );
  const summary = window.getByRole("group", { name: "Changed in this turn" });
  await expect(summary).toContainText("Jobs");
  await treeRow(nav, "Jobs").click();
  await expect(main.getByRole("tab")).toHaveText(["Done", "Table", "To do"]);
  // It is the first one now, so it opens first.
  await expect(titles).toHaveText(["Mend the fence"]);
  await stepBack(window);
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await expect(main.getByRole("tab")).toHaveText(["Table", "To do"]);
});

test("changing a Property loses nothing, whoever changes it", async ({ window }) => {
  const nav = await addPlainProject(window, "Garden");
  const jobs = await addDatabase(window, "Jobs");
  const main = window.getByRole("main");
  await main.getByRole("button", { name: "Add a Property" }).click();
  await window.keyboard.type("Takes");
  await window.getByRole("dialog").getByRole("button", { name: "Text" }).click();
  await expect(main.getByRole("button", { name: "Takes", exact: true })).toBeFocused();
  const takes = (title: string) =>
    main.getByRole("button", { name: new RegExp(`^Takes of ${title}: `) });
  for (const [title, long] of [
    ["Mend the fence", "3.5"],
    ["Lay the path", "a day"],
  ] as const) {
    await main.getByRole("button", { name: "Add a row" }).click();
    await window.keyboard.type(title);
    await window.keyboard.press("Enter");
    await takes(title).click();
    await window.keyboard.type(long);
    await window.keyboard.press("Enter");
    await expect(takes(title)).toHaveText(long);
  }

  // A type that not every value fits asks first.
  const column = (name: string) => main.getByRole("button", { name, exact: true });
  await column("Takes").click();
  await window.getByRole("menuitem", { name: "Edit" }).click();
  const panel = window.getByRole("dialog", { name: "Property" });
  await panel.getByRole("button", { name: "Type: Text" }).click();
  await window.getByRole("menuitem", { name: "Number" }).click();
  await expect(panel.getByRole("group", { name: "Change to Number?" })).toContainText(
    "1 of 2 values doesn't fit: “a day”.",
  );
  await panel.getByRole("button", { name: "Change to Number" }).click();
  await expect(panel.getByRole("button", { name: "Type: Number" })).toBeVisible();
  await window.keyboard.press("Escape");
  await expect(takes("Mend the fence")).toHaveText("3,5");
  await expect(takes("Lay the path")).toHaveAccessibleName("Takes of Lay the path: empty");

  // The old Property is in the Trash whole, and comes back beside the new one.
  await nav.getByRole("link", { name: "Trash" }).click();
  await expect(main.getByRole("listitem")).toContainText("Property of Jobs, with 2 values");
  await main.getByRole("button", { name: "Restore Takes (Text)" }).click();
  await main.getByRole("link", { name: "Open" }).click();
  await expect(main.getByRole("button", { name: /^Takes \(Text\) of Lay the path: / })).toHaveText(
    "a day",
  );

  // Ctrl+Z takes back one thing after the other: that it was restored, then its type.
  await column("Takes").focus();
  await window.keyboard.press("ControlOrMeta+z");
  await expect(column("Takes (Text)")).toBeHidden();
  await window.keyboard.press("ControlOrMeta+z");
  await expect(takes("Lay the path")).toHaveText("a day");

  // Claude is told what would be emptied, and its turn is undone in one step.
  const change = (how: object) =>
    `loom change_database ${JSON.stringify({ database: jobs, change: [{ property: "Takes", ...how }] })}`;
  await startChat(
    window,
    "Garden",
    [
      `loom read ${JSON.stringify({ page: jobs })}`,
      change({ type: "number" }),
      change({ type: "number", emptying: 1 }),
      change({ delete: true }),
    ].join("\n"),
  );
  const summary = window.getByRole("group", { name: "Changed in this turn" });
  await expect(summary).toContainText("Jobs");
  await treeRow(nav, "Jobs").click();
  await expect(main.getByRole("link", { name: "Lay the path" })).toBeVisible();
  await expect(column("Takes")).toBeHidden();
  await stepBack(window);
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await expect(takes("Lay the path")).toHaveText("a day");
  await expect(takes("Mend the fence")).toHaveText("3.5");
});

test("a Database and a row go back to a Version, which asks first", async ({ window }) => {
  const nav = await addPlainProject(window, "Garden");
  const jobs = await addDatabase(window, "Jobs");
  const main = window.getByRole("main");
  await main.getByRole("button", { name: "Add a Property" }).click();
  await window.keyboard.type("Takes");
  await window.getByRole("dialog").getByRole("button", { name: "Text" }).click();
  const takes = main.getByRole("button", { name: /^Takes of Lay the path: / });
  await main.getByRole("button", { name: "Add a row" }).click();
  await window.keyboard.type("Lay the path");
  await window.keyboard.press("Enter");
  await takes.click();
  await window.keyboard.type("a day");
  await window.keyboard.press("Enter");
  await expect(takes).toHaveText("a day");

  // Claude makes a Number of it, which the person takes back.
  await startChat(
    window,
    "Garden",
    [
      `loom read ${JSON.stringify({ page: jobs })}`,
      `loom change_database ${JSON.stringify({
        database: jobs,
        change: [{ property: "Takes", type: "number", emptying: 1 }],
      })}`,
    ].join("\n"),
  );
  await window
    .getByRole("group", { name: "Changed in this turn" })
    .getByRole("button", { name: "Undo Page changes" })
    .click();
  await treeRow(nav, "Jobs").click();
  await expect(takes).toHaveText("a day");

  // Going back to Claude's Version empties what doesn't fit, as by hand: it asks.
  const claudes = async (of: string) => {
    await topBar(window)
      .getByRole("button", { name: `More for ${of}`, exact: true })
      .click();
    await window.getByRole("menuitem", { name: "History" }).click();
    await window
      .getByRole("complementary", { name: "History" })
      .getByRole("button", { name: /^\d\d:\d\d Claude/ })
      .click();
  };
  await claudes("Jobs");
  const old = main.getByRole("region", { name: "An old Version" });
  await expect(old.getByRole("list", { name: "What changed" })).toContainText(
    "Changed Takes to Number",
  );
  await old.getByRole("button", { name: "Restore this Version" }).click();
  await expect(old).toContainText("1 of 1 value of Takes doesn't fit");
  await old.getByRole("button", { name: "Restore anyway" }).click();
  await expect(old).toBeHidden();
  // Beside the history the rows are a list, which has only the values there are.
  await expect(main.getByRole("link", { name: "Lay the path" })).toBeVisible();
  await expect(main.getByText("a day", { exact: true })).toBeHidden();
  await window.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(main.getByText("a day", { exact: true })).toBeVisible();

  // The row's own history has its value, too. The row takes the place of the history first.
  await main.getByRole("link", { name: "Lay the path" }).click();
  // It stands beside the page, not in it.
  await window.getByRole("link", { name: "Open Lay the path as a page" }).click();
  await claudes("Lay the path");
  await expect(old.getByText("a day", { exact: true })).toHaveRole("deletion");
  await old.getByRole("button", { name: "Restore this Version" }).click();
  await expect(takes).toHaveText("Empty");
  await window.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(takes).toHaveText("a day");
});

test("a Formula is worked out for each row, and kept once it works", async ({ window }) => {
  const nav = await addPlainProject(window, "Garden");
  const toBuy = await addDatabase(window, "To buy");
  await startChat(
    window,
    "Garden",
    [
      `loom read ${JSON.stringify({ page: toBuy })}`,
      `loom change_database ${JSON.stringify({
        database: toBuy,
        add: [
          { name: "Price", type: "number", look: "euro" },
          { name: "Amount", type: "number" },
        ],
      })}`,
      `loom create ${JSON.stringify({
        pages: [
          { title: "Gravel", in: toBuy, values: { Price: 42, Amount: 4 } },
          { title: "Twine", in: toBuy, values: { Price: 3.2, Amount: 0 } },
        ],
      })}`,
    ].join("\n"),
  );
  await expect(window.getByRole("group", { name: "Changed in this turn" })).toBeVisible();
  await treeRow(nav, "To buy").click();

  // By the keyboard, with what is suggested.
  const main = window.getByRole("main");
  await main.getByRole("button", { name: "Add a Property" }).click();
  await window.keyboard.type("Each");
  await window.getByRole("dialog").getByRole("button", { name: "Formula" }).click();
  const line = window.getByRole("textbox", { name: "Formula" });
  await expect(line).toBeFocused();
  await window.keyboard.type("pr");
  await window.keyboard.press("Enter");
  await window.keyboard.type("/am");
  await window.keyboard.press("Tab");
  await expect(line).toHaveValue("[Price]/[Amount]");
  // The browser's own Undo takes a suggestion back.
  await window.keyboard.press("ControlOrMeta+z");
  await expect(line).toHaveValue("[Price]/am");
  await window.keyboard.press("End");
  await window.keyboard.type("o");
  await window.keyboard.press("Enter");
  await expect(line).toHaveValue("[Price]/[Amount]");
  await window.getByRole("button", { name: "Save" }).click();
  const each = (row: string) => main.getByRole("button", { name: `Each of ${row}: ` });
  await expect(each("Gravel")).toHaveText("10,5");
  await expect(each("Twine")).toHaveText("#DIV/0!");

  // What it reads changes, and so does it. Leaving its panel keeps another line.
  await main.getByRole("button", { name: /^Amount of Gravel/ }).click();
  await window.keyboard.type("8");
  await window.keyboard.press("Enter");
  await expect(each("Gravel")).toHaveText("5,25");
  await each("Gravel").click();
  await expect(line).toHaveAccessibleDescription("“Gravel” gives 5,25");
  await line.press("End");
  await window.keyboard.type("*2");
  await window.getByRole("button", { name: "Close Formula" }).click();
  await expect(window.getByText("Changed the Formula of Each.")).toBeVisible();
  await expect(each("Gravel")).toHaveText("10,5");
  await window.reload();
  await expect(each("Gravel")).toHaveText("10,5");

  // What it reads goes, or gets another type: its name says why, and has the way back.
  const inMenuOf = async (name: string | RegExp, item: string) => {
    await main.getByRole("button", { name, exact: true }).click();
    await window.getByRole("menuitem", { name: item, exact: true }).click();
  };
  await inMenuOf("Price", "Delete");
  await expect(each("Gravel")).toHaveText("#REF!");
  await inMenuOf("Each: Price was deleted.", "Restore Price");
  await expect(each("Gravel")).toHaveText("10,5");
  await inMenuOf("Price", "Edit");
  await window.getByRole("button", { name: "Type: Number" }).click();
  await window.getByRole("menuitem", { name: "Text" }).click();
  await window.keyboard.press("Escape");
  await expect(each("Gravel")).toHaveText("#VALUE!");
  await inMenuOf("Each: Price is a Text now.", "Make Price a Number again");
  await expect(window.getByText("Changed Price to Number.")).toBeVisible();
  await expect(each("Gravel")).toHaveText("10,5");
});

test("a board's cards go from column to column, by the person and by Claude", async ({
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  const jobs = await addDatabase(window, "Jobs");
  const main = window.getByRole("main");

  // A board without a Status or a Choice offers to add one.
  await main.getByRole("button", { name: "Add a View" }).click();
  await window.getByRole("menuitem", { name: "Board", exact: true }).click();
  await expect(window.getByRole("textbox", { name: "Name" })).toBeFocused();
  await window.keyboard.press("Enter");
  await main.getByRole("button", { name: "Add a Status" }).click();
  const cards = (column: string) => main.getByRole("list", { name: column }).getByRole("link");
  await expect(cards("In progress")).toHaveCount(0);
  for (const title of ["Lay the path", "Mend the fence", "Water the beans"]) {
    await main.getByRole("button", { name: "New in To do" }).click();
    await typeInNewRow(window, title);
    await expect(main.getByRole("link", { name: title })).toBeFocused();
  }
  await expect(cards("To do")).toHaveText(["Water the beans", "Mend the fence", "Lay the path"]);

  // By dragging, by the keyboard, and into a column that is folded.
  await cards("To do")
    .getByText("Lay the path")
    .dragTo(main.getByRole("region", { name: "Done" }));
  await expect(cards("Done")).toHaveText(["Lay the path"]);
  await cards("To do")
    .getByText("Water the beans")
    .dragTo(main.getByRole("listitem").filter({ hasText: "Lay the path" }), {
      targetPosition: { x: 60, y: 4 },
    });
  await expect(cards("Done")).toHaveText(["Water the beans", "Lay the path"]);
  await main.getByRole("link", { name: "Mend the fence" }).focus();
  await window.keyboard.press("Alt+ArrowRight");
  await expect(cards("In progress")).toHaveText(["Mend the fence"]);
  await expect(main.getByRole("link", { name: "Mend the fence" })).toBeFocused();
  await main.getByRole("button", { name: "Fold Done" }).click();
  const done = main.getByRole("button", { name: /^Done \d/ });
  await expect(done).toContainText("2");
  await cards("In progress").getByText("Mend the fence").dragTo(done);
  await expect(done).toContainText("3");
  await window.reload();
  await expect(done).toContainText("3");
  await expect(cards("In progress")).toHaveCount(0);

  await startChat(
    window,
    "Garden",
    [
      `loom read ${JSON.stringify({ page: jobs })}`,
      `loom change_database ${JSON.stringify({
        database: jobs,
        views: [{ view: "Board", folded: ["To do"] }],
      })}`,
    ].join("\n"),
  );
  const summary = window.getByRole("group", { name: "Changed in this turn" });
  await expect(summary).toContainText("Jobs");
  await treeRow(nav, "Jobs").click();
  await main.getByRole("tab", { name: "Board" }).click();
  await expect(main.getByRole("button", { name: /^To do 0/ })).toBeVisible();
  await expect(cards("Done")).toHaveText(["Mend the fence", "Water the beans", "Lay the path"]);
  await stepBack(window);
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await main.getByRole("tab", { name: "Board" }).click();
  await expect(done).toContainText("3");
});

test("a Formula adds up the rows of another Database that link to its row", async ({ window }) => {
  const nav = await addPlainProject(window, "Garden");
  const plans = await addDatabase(window, "Plans");
  const properties = [
    { name: "Plan", type: "pages", linksTo: plans, single: true },
    { name: "Hours", type: "number" },
  ];
  await startChat(
    window,
    "Garden",
    [
      `loom create ${JSON.stringify({ pages: [{ title: "Shed", in: plans }] })}`,
      `loom create ${JSON.stringify({ pages: [{ title: "Steps", database: { properties } }] })}`,
    ].join("\n"),
  );
  await expect(window.getByRole("group", { name: "Changed in this turn" })).toBeVisible();

  const main = window.getByRole("main");
  await treeRow(nav, "Steps").click();
  for (const [name, hours] of [
    ["Dig", "3"],
    ["Haul", "5"],
  ] as const) {
    await main.getByRole("button", { name: "Add a row" }).click();
    await window.keyboard.type(name);
    await window.keyboard.press("Enter");
    await main.getByRole("button", { name: `Hours of ${name}: ` }).click();
    await window.keyboard.type(hours);
    await window.keyboard.press("Enter");
    await main.getByRole("button", { name: `Plan of ${name}: ` }).click();
    await window.keyboard.type("Shed");
    await window.getByRole("option", { name: /^Shed/ }).click();
    await window.keyboard.press("Escape");
  }

  // The names of the other Database are suggested, and what it gives is there at once.
  await treeRow(nav, "Plans").click();
  await main.getByRole("button", { name: "Add a Property" }).click();
  await window.keyboard.type("Hours");
  await window.getByRole("dialog").getByRole("button", { name: "Formula" }).click();
  const line = window.getByRole("textbox", { name: "Formula" });
  await expect(line).toBeFocused();
  await window.keyboard.type("SUM(ste");
  await window.keyboard.press("Enter");
  await window.keyboard.type(".hou");
  await window.keyboard.press("Enter");
  await window.keyboard.press("End");
  await window.keyboard.type(")");
  await expect(line).toHaveValue("SUM([Steps].[Hours])");
  await expect(line).toHaveAccessibleDescription("“Shed” gives 8");
  await window.getByRole("button", { name: "Save" }).click();
  const hours = main.getByRole("button", { name: "Hours of Shed: " });
  await expect(hours).toHaveText("8");

  // It follows what changes there.
  await treeRow(nav, "Steps").click();
  await main.getByRole("button", { name: "Hours of Haul: " }).click();
  await window.keyboard.type("6");
  await window.keyboard.press("Enter");
  await expect(main.getByRole("button", { name: "Hours of Haul: " })).toHaveText("6");
  await treeRow(nav, "Plans").click();
  await expect(hours).toHaveText("9");
  await window.reload();
  await expect(hours).toHaveText("9");
});

test("a View in a Page is set up from two windows, and each takes back its own", async ({
  app,
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Page" }).click();
  await expect(window.getByRole("textbox", { name: "Page title" })).toBeFocused();
  await window.keyboard.type("Spec\nWhat there is to do\n");
  await window.keyboard.type("/view");
  await expect(window.getByRole("listbox", { name: "Add a block" })).toBeVisible();
  await window.keyboard.press("Enter");
  await window.keyboard.type("Jobs");
  await window.getByRole("option", { name: /^New Database “Jobs”/ }).click();

  const viewIn = (page: typeof window) => {
    const text = page.getByRole("textbox", { name: "Text" });
    const setTo = async (menu: string, choice: string) => {
      await text.getByRole("button", { name: "More for the View Jobs" }).click();
      await page.getByRole("menuitem", { name: menu }).hover();
      await page.getByRole("menuitem", { name: choice, exact: true }).click();
    };
    return { text, setTo, board: text.getByText("A board needs a Status or a Choice") };
  };
  const here = viewIn(window);
  await here.text.getByRole("button", { name: "Add a row" }).click();
  await window.keyboard.type("Mend the fence");
  await window.keyboard.press("Enter");
  await window.keyboard.press("Escape");
  await expect(here.text.getByRole("link", { name: "Mend the fence" })).toBeVisible();
  await here.text.getByRole("button", { name: "Add a Property" }).click();
  await window.keyboard.type("Who");
  await window.getByRole("dialog").getByRole("button", { name: "Text" }).click();
  await expect(here.text.getByRole("button", { name: "Who", exact: true })).toBeFocused();

  const { tab, browser } = await openBrowserTab(app);
  try {
    await tab.goto(new URL(new URL(window.url()).pathname, tab.url()).href);
    const there = viewIn(tab);
    await expect(there.text.getByRole("link", { name: "Mend the fence" })).toBeVisible();
    // One gives it another layout, the other a sorting.
    await there.setTo("Layout", "Board");
    await expect(here.board).toBeVisible();
    await here.text.getByRole("button", { name: /^Sort/ }).click();
    await window.getByRole("dialog").getByRole("button", { name: "Sort by" }).click();
    await window.getByRole("menuitem", { name: "Who" }).click();
    await window.keyboard.press("Escape");
    await expect(there.text.getByRole("button", { name: /^Sort/ })).toContainText("1");

    // The Undo of the text takes back the layout alone.
    await there.text.getByText("What there is to do").click();
    await tab.keyboard.press("ControlOrMeta+z");
    await expect(here.board).toHaveCount(0);
    await expect(here.text.getByRole("button", { name: /^Sort/ })).toContainText("1");
    await expect(there.text.getByRole("button", { name: /^Sort/ })).toContainText("1");
  } finally {
    await browser.close();
  }
  await window.reload();
  await expect(here.text.getByRole("link", { name: "Mend the fence" })).toBeVisible();
  await expect(here.text.getByRole("button", { name: /^Sort/ })).toContainText("1");
});

test("a Page with a View comes with all of it at once, and the one before stays until then", async ({
  ui,
}) => {
  const nav = await addPlainProject(ui, "Garden");
  const newPage = async (typed: string) => {
    await pickInRow(ui, "Garden", "New Page");
    const title = ui.getByRole("textbox", { name: "Page title" });
    await expect(title).toHaveValue("");
    await expect(title).toBeFocused();
    await ui.keyboard.type(typed);
  };
  await newPage("Spec\nWhat there is to do\n/view");
  await expect(ui.getByRole("listbox", { name: "Add a block" })).toBeVisible();
  await ui.keyboard.press("Enter");
  await ui.keyboard.type("Jobs");
  await ui.getByRole("option", { name: /^New Database “Jobs”/ }).click();
  const text = ui.getByRole("textbox", { name: "Text" });
  await text.getByRole("button", { name: "Add a row" }).click();
  await ui.keyboard.type("Mend the fence");
  await ui.keyboard.press("Enter");
  await ui.keyboard.press("Escape");
  const row = text.getByRole("link", { name: "Mend the fence", exact: true });
  await expect(row).toBeVisible();
  await newPage("Notes\nBeans by the fence");
  await expect(treeRow(nav, "Notes")).toBeVisible();
  // Nothing is known of either any more, as in a Loom that was just started.
  await ui.reload();
  await expect(text).toHaveText("Beans by the fence");

  // What each frame shows from here on.
  await ui.evaluate(`{
    window.frames_ = new Set();
    const look = () => {
      const main = document.querySelector("main");
      const isThere = /Beans by the fence|Mend the fence/.test(main.textContent);
      window.frames_.add(main.querySelector("textarea")?.value + (isThere ? "" : " without its text"));
      requestAnimationFrame(look);
    };
    look();
  }`);
  await treeRow(nav, "Spec").click();
  await expect(row).toBeVisible();
  expect(await ui.evaluate("[...window.frames_]")).toEqual(["Notes", "Spec"]);
});

test("rows and Pages start from Templates, which are in no list of Pages", async ({ window }) => {
  const nav = await addPlainProject(window, "Garden");
  const main = window.getByRole("main");
  const title = window.getByRole("textbox", { name: "Page title" });
  const text = window.getByRole("textbox", { name: "Text" });

  // One of the Project, which an empty Page offers then.
  await topBar(window).getByRole("button", { name: "More for Garden" }).click();
  await window.getByRole("menuitem", { name: "New Template" }).click();
  await expect(main.getByText(/^Template for Garden\./)).toBeVisible();
  await expect(title).toBeFocused();
  await window.keyboard.type("Visit");
  await window.keyboard.press("Enter");
  await window.keyboard.type("What grows there");
  await expect(text).toHaveText("What grows there");
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Page", exact: true }).click();
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("");
  await main.getByRole("button", { name: "Visit", exact: true }).click();
  await expect(text).toHaveText("What grows there");
  await expect(title).toBeFocused();
  await window.keyboard.type("The old orchard");
  await expect(treeRow(nav, "The old orchard")).toBeVisible();
  await expect(treeRow(nav, "Visit")).toHaveCount(0);

  // A row saved as one, with its value and its text.
  await addDatabase(window, "Jobs");
  await main.getByRole("button", { name: "Add a Property" }).click();
  await window.keyboard.type("Who");
  await window.getByRole("dialog").getByRole("button", { name: "Text" }).click();
  await expect(main.getByRole("button", { name: "Who", exact: true })).toBeFocused();
  await main.getByRole("button", { name: "Add a row" }).click();
  await window.keyboard.type("Prune the pear");
  await window.keyboard.press("Tab");
  await window.keyboard.type("Kim");
  await window.keyboard.press("Enter");
  await openAsPage(window, "Prune the pear");
  await expect(title).toHaveValue("Prune the pear");
  await text.click();
  await window.keyboard.type("Sharpen the shears");
  await expect(text).toHaveText("Sharpen the shears");
  await topBar(window).getByRole("button", { name: "More for Prune the pear" }).click();
  await window.getByRole("menuitem", { name: "Save as Template" }).click();
  await expect(main.getByText(/^Template for Jobs\./)).toBeVisible();
  await expect(text).toHaveText("Sharpen the shears");
  await title.fill("Pruning");
  await topBar(window).getByRole("button", { name: "More for Pruning" }).click();
  await window.getByRole("menuitem", { name: "Use for every new row" }).click();
  await expect(main.getByText(/^Template for Jobs, used for every new row\./)).toBeVisible();

  await treeRow(nav, "Jobs").click();
  const row = (name: string) =>
    main.getByRole("row").filter({ has: window.getByRole("link", { name, exact: true }) });
  await expect(row("Prune the pear")).toBeVisible();
  await expect(row("Pruning")).toHaveCount(0);
  await main.getByRole("button", { name: "New row" }).click();
  await typeInNewRow(window, "Prune the plum");
  await expect(row("Prune the plum")).toContainText("Kim");
  await main.getByRole("button", { name: "Templates" }).click();
  await window.getByRole("dialog").getByRole("button", { name: "Empty" }).click();
  await typeInNewRow(window, "Rake the leaves");
  await expect(row("Rake the leaves")).toBeVisible();
  await expect(row("Rake the leaves")).not.toContainText("Kim");
  await openAsPage(window, "Prune the plum");
  await expect(title).toHaveValue("Prune the plum");
  await expect(text).toHaveText("Sharpen the shears");
});

test("what is due shows on Home and in All tasks until it is done", async ({ window }) => {
  const nav = await addPlainProject(window, "Garden");
  await startChat(
    window,
    "Garden",
    `loom create ${JSON.stringify({
      pages: [
        {
          title: "Jobs",
          database: {
            properties: [
              { name: "State", type: "status" },
              { name: "Until", type: "date" },
            ],
          },
        },
      ],
    })}`,
  );
  await treeRow(nav, "Jobs").click();
  const main = window.getByRole("main");
  for (const title of ["Lay the path", "Mend the fence"]) {
    await main.getByRole("button", { name: "Add a row" }).click();
    await window.keyboard.type(title);
    await window.keyboard.press("Enter");
    await window.keyboard.press("Enter");
    await expect(main.getByRole("link", { name: title })).toBeFocused();
  }
  await main.getByRole("button", { name: "Until of Mend the fence" }).click();
  await window.keyboard.type("yesterday");
  await window.keyboard.press("Enter");

  // Nothing is due before the person says which Date it is that says so.
  await nav.getByRole("link", { name: "All tasks" }).click();
  const group = (name: string) => main.getByRole("list", { name }).getByRole("link");
  await expect(group("No date")).toHaveText(["Lay the path", "Mend the fence"]);
  await stepBack(window);
  await main.getByRole("button", { name: "Until", exact: true }).click();
  await window.getByRole("menuitem", { name: "Due date" }).click();
  await expect(main.getByRole("button", { name: "Due date Until" })).toBeVisible();
  await nav.getByRole("link", { name: "Home" }).click();
  await expect(group("Today")).toHaveText(["Mend the fence"]);
  await main.getByRole("link", { name: "All tasks" }).click();
  await expect(group("Overdue")).toHaveText(["Mend the fence"]);
  await expect(group("No date")).toHaveText(["Lay the path"]);

  await main.getByRole("button", { name: "State of Mend the fence" }).click();
  await window.getByRole("option", { name: "Done" }).click();
  await expect(main.getByRole("button", { name: "State of Mend the fence" })).toHaveText("Done");
  await expect(group("Overdue")).toHaveText(["Mend the fence"]);
  await window.reload();
  await expect(group("No date")).toHaveText(["Lay the path"]);
  await expect(group("Overdue")).toHaveCount(0);
});

test("an empty Project starts with Loom's Daily notes, and New and Today open one note there", async ({
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  const main = window.getByRole("main");
  await main.getByRole("button", { name: "Daily notes" }).click();
  const title = window.getByRole("textbox", { name: "Page title" });
  await expect(title).toHaveValue("Daily notes");
  await expect(main.getByRole("button", { name: "New row" })).toBeFocused();
  await window.keyboard.press("Enter");
  await expect(title).toHaveValue(/^\w+day, \d/);
  const note = await title.inputValue();

  await treeRow(nav, "Daily notes").click();
  await expect(main.getByRole("link", { name: note })).toBeVisible();
  // No question which Project keeps them.
  await nav.getByRole("link", { name: "Today", exact: true }).click();
  await expect(title).toHaveValue(note);
  await expect(main.getByText("Which Project")).toHaveCount(0);
});
