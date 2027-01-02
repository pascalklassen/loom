// How a Page looks but for its cover, over the wire: the person's and Claude's changes to
// it, and what goes along with the Page (docs/adr/0017-a-page-style-is-values-not-css.md).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  plainFigureLook,
  plainLook,
  type Page,
  type PageStyle,
  type StylePart,
} from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
const worktrees = mkdtempSync(join(tmpdir(), "loom-looks-"));
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees], {
    clock: new Date(2026, 9, 1, 9),
  });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  rmSync(worktrees, { recursive: true, force: true });
});

const sea = { main: "#3d7ea6", tint: "soft" } as const;
const serif = { font: "serif", size: "normal" } as const;
const cards = {
  on: ["columns", "views"],
  fill: "plain",
  edge: "thin",
  corners: 12,
  spacing: "normal",
} satisfies PageStyle["cards"];

const newPage = (title: string, more: object = {}) =>
  loom.client.page.create({ projectId, workspaceId: null, parentId: null, title, ...more });
const set = (pageId: string, change: StylePart) => loom.client.page.setStyle({ pageId, change });
async function styleOf(id: string): Promise<PageStyle | undefined> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data.find((page: Page) => page.id === id)?.style;
  }
  return undefined;
}

test("each part is a change of its own, and going back brings them all", async () => {
  const { id } = await newPage("Beds");
  await set(id, { part: "colour", to: sea });
  await set(id, { part: "letters", to: serif });
  expect(await styleOf(id)).toEqual({ colour: sea, letters: serif });
  const [styled] = await loom.client.page.versions({ pageId: id });
  await server.setClock(new Date(2026, 9, 1, 14));
  await set(id, { part: "cards", to: cards });
  await set(id, { part: "colour", to: null });
  expect(await styleOf(id)).toEqual({ letters: serif, cards });
  await loom.client.page.restore({ pageId: id, versionId: styled!.id });
  expect(await styleOf(id)).toEqual({ colour: sea, letters: serif });
});

test("a part is only what Loom can draw", async () => {
  const { id } = await newPage("Refused");
  const wrong = [
    { part: "colour", to: { main: "red; background: url(x)", tint: "soft" } },
    { part: "letters", to: { font: "Comic Sans", size: "normal" } },
    { part: "cards", to: { ...cards, corners: 400 } },
    { part: "cards", to: { ...cards, on: [] } },
    { part: "css", to: "body { display: none }" },
  ];
  for (const change of wrong) {
    // oxlint-disable-next-line no-await-in-loop
    await expect(set(id, change as StylePart)).rejects.toThrow("Input validation failed");
  }
  expect(await styleOf(id)).toBeUndefined();
});

test("a Template passes on each part that the Page has none of", async () => {
  const template = await newPage("Plan", { template: true });
  await set(template.id, { part: "colour", to: sea });
  await set(template.id, { part: "cards", to: cards });
  expect((await newPage("Spring", { from: template.id })).style).toEqual({ colour: sea, cards });
  const own = await newPage("Autumn");
  const clay = { main: "#a8573f", tint: "strong" } as const;
  await set(own.id, { part: "colour", to: clay });
  await loom.client.page.startFrom({ pageId: own.id, template: template.id });
  expect(await styleOf(own.id)).toEqual({ colour: clay, cards });
});

test("Claude gives a Page a look, changes some of it, reads it and takes it away", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const made = await chat.calls("create", {
    pages: [{ title: "New", style: { color: "#3d7ea6", font: "serif", cards: {} } }],
  });
  const style = { colour: sea, letters: serif, cards };
  expect(made).toMatchObject({ isError: false, pages: [{ change: { style } }] });
  const pageId = made.pages![0]!.id;
  expect(await styleOf(pageId)).toEqual(style);

  const restyle = (change: object | null) =>
    chat.calls("edit", { edits: [{ page: pageId, style: change }] });
  const headings = { colour: "main", size: "normal", weight: "normal", mark: "line" };
  expect(
    await restyle({ tint: "strong", font: "theme", headings: { color: "main", mark: "line" } }),
  ).toMatchObject({
    isError: false,
    pages: [
      {
        change: {
          style: [
            { part: "colour", before: sea, to: { ...sea, tint: "strong" } },
            { part: "letters", before: serif, to: null },
            { part: "headings", before: null, to: headings },
          ],
        },
      },
    ],
  });
  await restyle({ cards: { corners: 4, on: ["folds", "folds"] } });
  expect(await styleOf(pageId)).toEqual({
    colour: { ...sea, tint: "strong" },
    headings,
    cards: { ...cards, corners: 4, on: ["folds"] },
  });
  const { text } = await chat.calls("read", { page: pageId });
  expect(text).toContain(
    'Its style is {"color":"#3d7ea6","tint":"strong","headings":{"color":"main","size":"normal","weight":"normal","mark":"line"},"cards":{"on":["folds"],"fill":"plain","edge":"thin","corners":4,"spacing":"normal"}}.',
  );
  // Setting what is there already changes nothing.
  const same = await restyle({ color: "#3d7ea6" });
  expect(same.pages![0]!.change).not.toHaveProperty("style");
  expect(await restyle(null)).toMatchObject({ isError: false });
  expect(await styleOf(pageId)).toBeUndefined();
});

test("Claude defines looks, gives them to blocks, and is told of one that isn't there", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const text =
    '<styled look="Warning">\n\nMind the frost.\n\n</styled>\n\n<styled look="Income">\n\nRent\n\n</styled>';
  const made = await chat.calls("create", {
    pages: [{ title: "Looks", text, style: { looks: { Warning: { color: "#b3541e" } } } }],
  });
  expect(made).toMatchObject({ isError: false });
  expect(made.text).toContain('It has no look called "Income"');
  const pageId = made.pages![0]!.id;
  const warning = { name: "Warning", ...plainLook, colour: "#b3541e" };
  expect(await styleOf(pageId)).toEqual({ looks: [warning] });

  const restyle = (style: object | null) =>
    chat.calls("edit", { edits: [{ page: pageId, style }] });
  const more = await restyle({
    looks: { Income: { fill: "none", words: "colored" }, Warning: { edge: "side" } },
    callouts: { color: "quiet" },
    dividers: { line: "dashed" },
    tables: { fill: "strong" },
    figures: { standsOut: "Free" },
  });
  expect(more).toMatchObject({ isError: false });
  expect(more.text).not.toContain("no look called");
  const income = { name: "Income", colour: "main", fill: "none", edge: "none", words: "coloured" };
  expect(await styleOf(pageId)).toEqual({
    looks: [{ ...warning, edge: "side" }, income],
    callouts: { ...plainLook, colour: "quiet" },
    dividers: { colour: "theme", line: "dashed" },
    tables: { colour: "main", fill: "strong", line: "none" },
    figures: { colour: "theme", standsOut: "Free" },
  });
  const { text: read } = await chat.calls("read", { page: pageId });
  expect(read).toContain('<styled look="Warning">\n\nMind the frost.\n\n</styled>');
  expect(read).toContain('"looks":{"Warning":{"color":"#b3541e","fill":"soft","edge":"side"');

  await restyle({ looks: { Warning: null }, figures: null, dividers: { line: "thin" } });
  expect(await styleOf(pageId)).toMatchObject({ looks: [income] });
  expect(Object.keys((await styleOf(pageId))!).toSorted()).toEqual(["callouts", "looks", "tables"]);
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, at) => [`Look ${at}`, {}]));
  expect((await restyle({ looks: many })).text).toContain("at most 12 looks");
  await restyle(null);
  expect(await styleOf(pageId)).toBeUndefined();
});

test("Claude designs each figure by its name, one at a time", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const { id } = await newPage("Figures");
  await chat.calls("read", { page: id });
  const restyle = (figures: object | null) =>
    chat.calls("edit", { edits: [{ page: id, style: { figures } }] });
  const made = await restyle({
    cards: true,
    each: { "Free beds": { fill: "full" }, Hours: { color: "#b3541e", fill: "none" } },
  });
  expect(made).toMatchObject({ isError: false });
  const free = { name: "Free beds", colour: "main", fill: "full", edge: "none", words: "coloured" };
  const hours = { name: "Hours", ...plainFigureLook, colour: "#b3541e", fill: "none" };
  const plain = { colour: "theme", standsOut: null };
  expect(await styleOf(id)).toEqual({ figures: { ...plain, cards: true, each: [free, hours] } });

  // Those that aren't named stay, and a name is found as the View finds it.
  await restyle({ each: { "free Beds": { edge: "thin" } } });
  expect((await styleOf(id))!.figures!.each).toEqual([{ ...free, edge: "thin" }, hours]);
  expect((await chat.calls("read", { page: id })).text).toContain(
    '"figures":{"color":"theme","standsOut":null,"cards":true,"each":{"Free beds":{"color":"main","fill":"full","edge":"thin","words":"colored"}',
  );
  // Its size comes from the place it has, not from its look.
  expect(await restyle({ each: { Free: { size: "huge" } } })).toMatchObject({ isError: true });
  const many = Object.fromEntries(Array.from({ length: 24 }, (_, at) => [`Figure ${at}`, {}]));
  expect((await restyle({ each: many })).text).toContain("at most 24 figures");
  await restyle({ cards: false, each: { "Free beds": null, Hours: null } });
  expect(await styleOf(id)).toBeUndefined();
});

test("Claude gives figures a width, one at a time", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const { id } = await newPage("Wide figures");
  await chat.calls("read", { page: id });
  const restyle = (figures: object | null) =>
    chat.calls("edit", { edits: [{ page: id, style: { figures } }] });
  await restyle({ widths: { "Free beds": 6, Hours: 4 } });
  const plain = { colour: "theme", standsOut: null };
  const hours = { name: "Hours", width: 4 };
  const widths = [{ name: "Free beds", width: 6 }, hours];
  expect(await styleOf(id)).toEqual({ figures: { ...plain, widths } });
  await restyle({ widths: { "free beds": null } });
  expect(await styleOf(id)).toEqual({ figures: { ...plain, widths: [hours] } });
  expect((await chat.calls("read", { page: id })).text).toContain('"widths":{"Hours":4}');
  expect(await restyle({ widths: { Hours: 1 } })).toMatchObject({ isError: true });
  await restyle({ widths: { Hours: null } });
  expect(await styleOf(id)).toBeUndefined();
});

test("Claude designs a look in full, the title and single words, and takes values of it away", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const text =
    '<styled look="Hero">\n\n# 2.400 €\n\n</styled>\n\nOnly <words look="Key word">until Friday</words>, <words look="Gone">then</words> no more.';
  const hero = {
    gradient: ["#0f4a3c", "#2f7f79"],
    words: "theme",
    corners: 24,
    shadow: "soft",
    spacing: "roomy",
    font: "serif",
    size: "huge",
    weight: "heavy",
    align: "center",
  };
  const made = await chat.calls("create", {
    pages: [
      {
        title: "Designed",
        text,
        style: {
          title: { color: "#0f4a3c", size: "huge", align: "center" },
          headings: { font: "mono" },
          cards: { shadow: "strong" },
          looks: { Hero: hero, "Key word": { fill: "none", words: "colored", weight: "heavy" } },
        },
      },
    ],
  });
  expect(made).toMatchObject({ isError: false });
  expect(made.text).toContain('It has no look called "Gone"');
  const pageId = made.pages![0]!.id;
  const { gradient, words: _words, ...others } = hero;
  const kept = {
    name: "Hero",
    ...plainLook,
    gradient: { colours: gradient, angle: 135 },
    ...others,
  };
  expect(await styleOf(pageId)).toEqual({
    pageTitle: { colour: "#0f4a3c", size: "huge", weight: "normal", align: "center" },
    headings: { colour: "theme", size: "normal", weight: "normal", mark: "none", font: "mono" },
    cards: { ...cards, shadow: "strong" },
    looks: [
      kept,
      { ...plainLook, name: "Key word", fill: "none", words: "coloured", weight: "heavy" },
    ],
  });
  const { text: read } = await chat.calls("read", { page: pageId });
  expect(read).toContain(
    '<words look="Key word">until Friday</words>, <words look="Gone">then</words>',
  );
  expect(read).toContain('"Hero":{"color":"main","gradient":["#0f4a3c","#2f7f79"],"angle":135');

  const restyle = (style: object | null) =>
    chat.calls("edit", { edits: [{ page: pageId, style }] });
  await restyle({
    title: { align: null, size: "normal", color: "theme" },
    headings: { font: null },
    cards: { shadow: null },
    looks: { Hero: { fill: "full", shadow: null, size: "large", align: null }, "Key word": null },
  });
  const { gradient: _gradient, shadow: _shadow, align: _align, ...left } = kept;
  expect(await styleOf(pageId)).toEqual({
    cards,
    looks: [{ ...left, fill: "full", size: "large" }],
  });
});

test("Claude designs the charts, the buttons and the tables of a Page, and takes that away", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const style = {
    tables: { color: "#0f4a3c", fill: "full", rows: "none", stripes: true, databases: true },
    charts: ["#0f4a3c", "#e0a030"],
    buttons: { kind: "outlined", corners: 16 },
    looks: { Hero: { fill: "full", charts: ["#ffd9a8"], buttons: { color: "#ffd9a8" } } },
  };
  const made = await chat.calls("create", { pages: [{ title: "Numbers", style }] });
  expect(made).toMatchObject({ isError: false });
  const pageId = made.pages![0]!.id;
  const tables = { colour: "#0f4a3c", fill: "full", line: "none" };
  const hero = { name: "Hero", ...plainLook, fill: "full" };
  expect(await styleOf(pageId)).toEqual({
    tables: { ...tables, rows: "none", stripes: true, databases: true },
    charts: { colours: style.charts },
    buttons: { colour: "main", kind: "outlined", corners: 16 },
    looks: [
      {
        ...hero,
        charts: { colours: ["#ffd9a8"] },
        buttons: { colour: "#ffd9a8", kind: "solid" },
      },
    ],
  });
  const { text: read } = await chat.calls("read", { page: pageId });
  expect(read).toContain('"charts":["#0f4a3c","#e0a030"]');
  expect(read).toContain('"buttons":{"color":"main","kind":"outlined","corners":16}');
  await chat.calls("edit", {
    edits: [
      {
        page: pageId,
        style: {
          tables: { rows: null, stripes: false, databases: false },
          charts: null,
          buttons: { corners: null },
          looks: { Hero: { charts: null, buttons: null } },
        },
      },
    ],
  });
  expect(await styleOf(pageId)).toEqual({
    tables,
    buttons: { colour: "main", kind: "outlined" },
    looks: [hero],
  });
});

test("a tint needs a color, and a look is told before an unread Page gets another", async () => {
  const { id } = await newPage("Unread");
  const chat = await AgentChat.start(loom, projectId);
  const restyle = (style: object) => chat.calls("edit", { edits: [{ page: id, style }] });
  await set(id, { part: "letters", to: serif });
  const told = await restyle({ tint: "soft" });
  expect(told).toMatchObject({ isError: true });
  expect(told.text).toContain('Its style is {"font":"serif","textSize":"normal"}');
  expect((await restyle({ tint: "soft" })).text).toContain("`tint` is a tint of the `color`");
  expect((await restyle({ color: null, tint: "soft" })).text).toContain("leave it out");
  expect(await styleOf(id)).toEqual({ letters: serif });
});

test("Undo of a turn takes back each part, but not one the person set since", async () => {
  const chat = await AgentChat.start(loom, projectId);
  const { id } = await newPage("Undone");
  const style = { color: "#3d7ea6", font: "serif" };
  const events = await chat.say(
    [
      ["read", { page: id }],
      ["edit", { edits: [{ page: id, style }] }],
    ]
      .map(([tool, input]) => `loom ${tool as string} ${JSON.stringify(input)}`)
      .join("\n"),
  );
  const { turn } = events.find((event) => event.type === "turn-started")!;
  const mine = { main: "#6d5aa8", tint: "none" } as const;
  await set(id, { part: "colour", to: mine });
  const undone = await loom.client.session.undoTurn({
    sessionId: chat.id,
    turn: turn!,
    again: false,
  });
  expect(undone.pages[0]).toMatchObject({ left: [{ what: "style", part: "colour" }] });
  expect(await styleOf(id)).toEqual({ colour: mine });
});
