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

test("a Custom block stands in a Page's text and works there", async ({ window, repo }) => {
  const path = await repo("garden");
  await addProject(window, path);
  const pages = [{ title: "Counter", block: true, text: `\`\`\`html\n${code}\n\`\`\`` }];
  await startChat(window, basename(path), `loom create ${JSON.stringify({ pages })}`);
  await treeRow(await sidebar(window), "Counter").click();
  const block = `/pages/${new URL(window.url()).pathname.split("/").at(-1)}`;
  const text = `Count them.\n\n\`\`\`custom-block\nblock: ${block}\n\`\`\`\n\nThen water them.`;
  await startChat(
    window,
    basename(path),
    `loom create ${JSON.stringify({ pages: [{ title: "Beds", text }] })}`,
  );
  await treeRow(await sidebar(window), "Beds").click();
  const counter = window.frameLocator('iframe[title="Counter"]');
  await counter.getByRole("button", { name: "Beds" }).click();
  await expect(counter.getByRole("status")).toHaveText("1");
  // Writing around it leaves it as it is.
  await window.getByText("Then water them.").click();
  await window.keyboard.type("Now. ");
  await expect(counter.getByRole("status")).toHaveText("1");
});

/** The app's server, asked as its window asks it. */
async function clientOf(userData: string) {
  const { port, secret } = serverFile.parse(
    JSON.parse(readFileSync(join(userData, serverFileName), "utf8")),
  );
  return connectClient({
    port,
    origin: `http://127.0.0.1:${port}`,
    cookie: `loom_session_${port}=${secret}`,
  });
}

const boats = `<ul></ul><output></output>
<script>
  let first = true;
  loom.onRows(({ rows, properties }) => {
    // Before any press: this leads nowhere, and changes nothing.
    if (first) loom.open(rows[0].id);
    if (first) loom.set(rows[0].id, { Wood: "Ash" });
    first = false;
    document.querySelector("output").textContent = properties.Wood.options.map(({ name }) => name).join("+");
    document.querySelector("ul").replaceChildren(...rows.map((row) => {
      const line = document.createElement("li");
      const way = document.createElement("button");
      way.textContent = row.title + ": " + row.values.Wood;
      way.onclick = () => loom.open(row.id);
      line.append(way);
      return line;
    }));
  });
</script>`;

test("a Custom block draws a View's rows, follows what changes, and leads to a row", async ({
  userData,
  window,
}) => {
  await expect(window.getByRole("navigation").first()).toBeVisible();
  const loom = await clientOf(userData);
  try {
    const { id } = await loom.client.project.add({ name: "Harbor" });
    const chat = await AgentChat.start(loom, id, "full-access");
    const wood = { name: "Wood", type: "choice", choices: ["Oak", "Ash"] };
    const text = `\`\`\`html\n${boats}\n\`\`\``;
    const made = await chat.calls("create", {
      pages: [
        { title: "Boats", database: { properties: [wood] } },
        { title: "Fleet", block: true, text },
      ],
    });
    const [database, block] = made.pages!.map((page) => `/pages/${page.id}`);
    await chat.calls("create", {
      pages: [
        { title: "Gull", in: database, values: { Wood: "Oak" } },
        { title: "Tern", in: database, values: { Wood: "Ash" } },
      ],
    });
    await chat.calls("change_database", {
      database,
      views: [
        {
          name: "Fleet",
          layout: "custom",
          block,
          before: "Table",
          filters: [{ property: "Wood", test: "is", value: "Oak" }],
        },
      ],
    });
    await treeRow(await sidebar(window), "Boats").click();
    const fleet = window.frameLocator('iframe[title="Fleet"]');
    await expect(fleet.getByRole("button")).toHaveText(["Gull: Oak"]);
    await expect(fleet.getByRole("status")).toHaveText("Oak+Ash");

    // The code goes on under the name it was written for.
    await chat.calls("read", { page: database });
    await chat.calls("change_database", {
      database,
      change: [{ property: "Wood", name: "Timber" }],
      views: [{ view: "Fleet", filters: [] }],
    });
    await expect(fleet.getByRole("button")).toHaveCount(2);
    await expect(fleet.getByRole("button", { name: "Tern: Ash" })).toBeVisible();

    // What Claude sees of it is drawn from the same rows.
    const looked = await chat.calls("read", { page: block, look: true });
    expect(looked.text).toContain("It was given the rows of the View “Fleet” of [Boats]");
    // Claude is told what its code may not do.
    expect(looked.text).toContain("called without a press, so nothing was changed");
    expect(looked.text.match(/\[image\]/g)).toHaveLength(3);

    // Nothing led away by itself.
    await expect(window.getByRole("textbox", { name: "Page title" })).toHaveValue("Boats");
    await fleet.getByRole("button", { name: "Tern: Ash" }).click();
    await expect(window.getByRole("textbox", { name: "Page title" })).toHaveValue("Tern");
  } finally {
    loom.close();
  }
});

const paint = `<input aria-label="Boat"><button>All</button><button>Odd</button><ul></ul>
<script>
  const [all, odd] = document.querySelectorAll("button");
  let shown = [];
  loom.onRows(({ rows, mayChange }) => {
    shown = rows;
    document.querySelector("ul").replaceChildren(...rows.map((row) => {
      const line = document.createElement("li");
      const tick = document.createElement("button");
      tick.textContent = row.title + ": " + row.values.Wood + (row.values.Painted ? ", painted" : "") + (mayChange ? "" : ", only shown");
      tick.onclick = () => {
        loom.set(row.id, { Painted: !row.values.Painted });
        loom.set(row.id, { Wood: "Ash" });
      };
      line.append(tick);
      return line;
    }));
  });
  all.onclick = () => shown.forEach((row) => loom.set(row.id, { Painted: true }));
  odd.onclick = () => loom.set(shown[0].id, { Wood: "Elm" });
  document.querySelector("input").onkeydown = ({ key, target }) => {
    if (key === "Enter") loom.add(target.value, { Painted: true });
  };
</script>`;

test("a Custom block changes rows as the person presses in it, and Undo takes it back", async ({
  userData,
  window,
}) => {
  await expect(window.getByRole("navigation").first()).toBeVisible();
  const loom = await clientOf(userData);
  try {
    const { id } = await loom.client.project.add({ name: "Harbor" });
    const elsewhere = await loom.client.project.add({ name: "Yard" });
    const chat = await AgentChat.start(loom, id, "full-access");
    const properties = [
      { name: "Wood", type: "choice", choices: ["Oak", "Ash"] },
      { name: "Painted", type: "checkbox" },
      { name: "Plan", type: "pages" },
    ];
    const text = `\`\`\`html\n${paint}\n\`\`\``;
    const made = await chat.calls("create", {
      pages: [
        { title: "Boats", database: { properties } },
        { title: "Paint", block: true, text },
      ],
    });
    const [database, block] = made.pages!.map((page) => `/pages/${page.id}`);
    const rows = await chat.calls("create", {
      pages: ["Gull", "Tern"].map((title) => ({ title, in: database, values: { Wood: "Oak" } })),
    });
    await chat.calls("change_database", {
      database,
      views: [{ name: "Paint", layout: "custom", block, before: "Table" }],
    });
    await treeRow(await sidebar(window), "Boats").click();
    const list = window.frameLocator('iframe[title="Paint"]').getByRole("listitem");
    await expect(list).toHaveText(["Gull: Oak", "Tern: Oak"]);

    // What one press sets is taken back as one, from inside the block too.
    await list.nth(1).getByRole("button").click();
    await expect(list).toHaveText(["Gull: Oak", "Tern: Ash, painted"]);
    await window.keyboard.press("ControlOrMeta+z");
    await expect(list).toHaveText(["Gull: Oak", "Tern: Oak"]);
    const frame = window.frameLocator('iframe[title="Paint"]');
    await frame.getByRole("button", { name: "All" }).click();
    await expect(list).toHaveText(["Gull: Oak, painted", "Tern: Oak, painted"]);
    await window.keyboard.press("ControlOrMeta+z");
    await expect(list).toHaveText(["Gull: Oak", "Tern: Oak"]);
    await window.keyboard.press("ControlOrMeta+Shift+z");
    await expect(list).toHaveText(["Gull: Oak, painted", "Tern: Oak, painted"]);

    await frame.getByRole("textbox", { name: "Boat" }).fill("Skua");
    await frame.getByRole("textbox", { name: "Boat" }).press("Enter");
    await expect(list.filter({ hasText: "Skua: undefined, painted" })).toBeVisible();

    await frame.getByRole("button", { name: "Odd" }).click();
    await expect(window.getByText(/^“Wood” can't be "Elm"/)).toBeVisible();

    // Told something out of another Project, it changes nothing any more.
    const plan = await loom.client.page.create({
      projectId: elsewhere.id,
      workspaceId: null,
      parentId: null,
      title: "Hull plan",
    });
    const [gull] = rows.pages!;
    const setup = await setupOf(loom, made.pages![0]!.id);
    const property = setup.properties.find(({ name }) => name === "Plan")!;
    await loom.client.database.setValues({
      rows: [{ page: gull!.id, values: { [property.id]: [plan.id] } }],
    });
    await expect(list.filter({ hasText: "Tern: Oak, painted, only shown" })).toBeVisible();
    await list.filter({ hasText: "Tern" }).getByRole("button").click();
    await expect(window.getByText(/something out of another Project/)).toBeVisible();
    await expect(list.filter({ hasText: "Tern: Oak, painted, only shown" })).toBeVisible();
  } finally {
    loom.close();
  }
});

async function setupOf(loom: Awaited<ReturnType<typeof clientOf>>, databaseId: string) {
  for await (const event of await loom.client.database.subscribe({ databaseId })) {
    if (event.type === "snapshot") return event.data.setup;
  }
  throw new Error("The Database told nothing");
}

test("Claude looks at a Custom block it made: pictures of it, and what failed in its code", async ({
  app,
  userData,
  window,
}) => {
  await expect(window.getByRole("navigation").first()).toBeVisible();
  const loom = await clientOf(userData);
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

test("Claude looks at a Page it styled: as it looks to the person, a long one in parts", async ({
  app,
  userData,
  window,
}) => {
  await expect(window.getByRole("navigation").first()).toBeVisible();
  const loom = await clientOf(userData);
  try {
    const { id } = await loom.client.project.add({ name: "Garden" });
    const chat = await AgentChat.start(loom, id);
    const jobs = await chat.calls("create", {
      pages: [
        {
          title: "Jobs",
          database: { properties: [{ name: "Hours", type: "number" }] },
        },
      ],
    });
    const database = `/pages/${jobs.pages![0]!.id}`;
    await chat.calls("create", {
      pages: ["Prune", "Rake"].map((title, at) => ({
        title,
        in: database,
        values: { Hours: at + 2 },
      })),
    });
    const text = [
      '<styled look="Warning">\n\n## Before the frost\n\nDrain the pipes.\n\n</styled>',
      `\`\`\`view\ndatabase: ${database}\nlayout: "table"\n\`\`\``,
      ...Array.from({ length: 60 }, (_, at) => `Bed ${at + 1} gets peas.`),
    ].join("\n\n");
    const style = { color: "#3d7ea6", tint: "soft", looks: { Warning: { color: "#b3541e" } } };
    const cover = { gradient: ["#2b2d42", "#8d6b94"], angle: 120 };
    const made = await chat.calls("create", { pages: [{ title: "Beds", text, style, cover }] });
    expect(made.text).toContain("read it with `look`");
    const page = made.pages![0]!.id;
    const looked = await chat.calls("read", { page, look: true });
    expect(looked.text).toContain("in light; in dark; as on a phone. Part 1 of 3");
    expect(looked.text.match(/\[image\]/g)).toHaveLength(3);
    const past = await chat.calls("read", { page, look: true, part: 9 });
    expect(past.text).toContain("only 3 parts");

    // Each tab of a View is there, one under the other.
    const tabs = [
      "```view",
      `database: ${database}`,
      "hidesControls: true",
      'name: "Rows"',
      'tab: "Sum"',
      'layout: "figures"',
      "```",
    ].join("\n");
    const two = await chat.calls("create", { pages: [{ title: "Tabs", text: tabs }] });
    const seen = await chat.calls("read", { page: two.pages![0]!.id, look: true });
    expect(seen.text).toContain("Of tabs all show here");
    expect(seen.text.match(/\[image\]/g)).toHaveLength(3);

    // And so does a Page that only the copy has, which it tries its design out on.
    const tried = await chat.calls("try_out", {
      steps: [
        { tool: "create", input: { pages: [{ title: "Tried", text: tabs, style, cover }] } },
        { tool: "read", input: { page: "/pages/new-1", look: true } },
      ],
    });
    expect(tried.text).toContain("Of tabs all show here");
    expect(tried.text.match(/\[image\]/g)).toHaveLength(3);

    // The windows speak the person's language from their first word on.
    const spoken = await app.evaluateHandle(({ app: loomApp }) => {
      const said: string[] = [];
      loomApp.on("browser-window-created", (_, { webContents }) => {
        webContents.once("dom-ready", async () => {
          said.push(await webContents.executeJavaScript("document.documentElement.lang"));
        });
      });
      return said;
    });
    await loom.client.settings.update({ language: "de-DE" });
    await expect(window.locator("html")).toHaveAttribute("lang", "de-DE");
    await chat.calls("read", { page: two.pages![0]!.id, look: true });
    expect(await spoken.jsonValue()).toEqual(["de-DE", "de-DE", "de-DE"]);
  } finally {
    loom.close();
  }
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});
