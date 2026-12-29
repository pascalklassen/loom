// A Database: made and filled by the person, then by Claude, whose turn can be undone.
// Then one with Tasks, whose statuses and links the person and Claude set up, and one
// seen in several Views, one on a board, and one in a Page's text.

import {
  expect,
  newProject,
  openBrowserTab,
  sidebar,
  startChat,
  test,
  treeRow,
} from "./fixtures.ts";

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

test("rows are Tasks once a Database has a Status, and their links count as links", async ({
  window,
}) => {
  const dialog = await newProject(window);
  await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill("Garden");
  await dialog.getByRole("button", { name: "Create Project" }).click();
  const nav = await sidebar(window);
  const title = window.getByRole("textbox", { name: "Page title" });
  for (const [kind, name] of [
    ["Page", "Plan of the beds"],
    ["Database", "Jobs"],
  ] as const) {
    await nav.getByRole("button", { name: "New", exact: true }).click();
    await window.getByRole("menuitem", { name: kind, exact: true }).click();
    await expect(title).toBeFocused();
    await window.keyboard.type(name);
    await expect(treeRow(nav, name)).toBeVisible();
  }
  const jobs = new URL(window.url()).pathname;
  const main = window.getByRole("main");
  await main.getByRole("button", { name: "New row" }).click();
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
  await window.goBack();
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await expect(row("Mend the fence")).toContainText("Waiting");
  await expect(row("Lay the path")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Size", exact: true })).toHaveCount(0);
});

test("a Database is seen in several Views, which the person and Claude make", async ({
  window,
}) => {
  const dialog = await newProject(window);
  await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill("Garden");
  await dialog.getByRole("button", { name: "Create Project" }).click();
  const nav = await sidebar(window);
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Database" }).click();
  await expect(window.getByRole("textbox", { name: "Page title" })).toBeFocused();
  await window.keyboard.type("Jobs");
  await expect(treeRow(nav, "Jobs")).toBeVisible();
  const jobs = new URL(window.url()).pathname;
  const main = window.getByRole("main");
  const titles = main.getByRole("rowheader");
  for (const [name, type] of [
    ["Done", "Checkbox"],
    ["Who", "Text"],
  ] as const) {
    await main.getByRole("button", { name: "Add a Property" }).click();
    await window.keyboard.type(name);
    await window.getByRole("dialog").getByRole("button", { name: type }).click();
    await expect(main.getByRole("button", { name, exact: true })).toBeFocused();
  }
  for (const title of ["Lay the path", "Water the beans", "Mend the fence"]) {
    await main.getByRole("button", { name: "New row" }).click();
    await window.keyboard.type(title);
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
  await filter.getByRole("button", { name: "Add a condition" }).click();
  await window.getByRole("menuitem", { name: "Done" }).click();
  await filter.getByRole("button", { name: "What Done must be: is ticked" }).click();
  await window.getByRole("menuitem", { name: "is not ticked" }).click();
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
  await window.goBack();
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await expect(main.getByRole("tab")).toHaveText(["Table", "To do"]);
});

test("a board's cards go from column to column, by the person and by Claude", async ({
  window,
}) => {
  const dialog = await newProject(window);
  await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill("Garden");
  await dialog.getByRole("button", { name: "Create Project" }).click();
  const nav = await sidebar(window);
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Database" }).click();
  await expect(window.getByRole("textbox", { name: "Page title" })).toBeFocused();
  await window.keyboard.type("Jobs");
  await expect(treeRow(nav, "Jobs")).toBeVisible();
  const jobs = new URL(window.url()).pathname;
  const main = window.getByRole("main");

  // A board without a Status or a Choice offers to add one.
  await main.getByRole("button", { name: "Add a View" }).click();
  await window.getByRole("menuitem", { name: "Board" }).click();
  await expect(window.getByRole("textbox", { name: "Name" })).toBeFocused();
  await window.keyboard.press("Enter");
  await main.getByRole("button", { name: "Add a Status" }).click();
  const cards = (column: string) => main.getByRole("list", { name: column }).getByRole("link");
  await expect(cards("In progress")).toHaveCount(0);
  for (const title of ["Lay the path", "Mend the fence", "Water the beans"]) {
    await main.getByRole("button", { name: "New in To do" }).click();
    await window.keyboard.type(title);
    await window.keyboard.press("Enter");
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
  await window.goBack();
  await summary.getByRole("button", { name: "Undo Page changes" }).click();
  await treeRow(nav, "Jobs").click();
  await main.getByRole("tab", { name: "Board" }).click();
  await expect(done).toContainText("3");
});

test("a View in a Page is set up from two windows, and each takes back its own", async ({
  app,
  window,
}) => {
  const dialog = await newProject(window);
  await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill("Garden");
  await dialog.getByRole("button", { name: "Create Project" }).click();
  const nav = await sidebar(window);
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
      await page.getByRole("menuitem", { name: choice }).click();
    };
    return { text, setTo, board: text.getByText("A board needs a Status or a Choice") };
  };
  const here = viewIn(window);
  await here.text.getByRole("button", { name: "New row" }).click();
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

test("what is due shows on Home and in All tasks until it is done", async ({ window }) => {
  const dialog = await newProject(window);
  await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill("Garden");
  await dialog.getByRole("button", { name: "Create Project" }).click();
  const nav = await sidebar(window);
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
  for (const title of ["Mend the fence", "Lay the path"]) {
    await main.getByRole("button", { name: "New row" }).click();
    await window.keyboard.type(title);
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
  await window.goBack();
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
