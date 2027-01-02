// Writing a Page: from New to words that are kept, in two windows at once.

import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { readZip } from "../apps/server/src/testing/read-zip.ts";
import {
  addPlainProject,
  expect,
  openBrowserTab,
  pickInRow,
  test,
  topBar,
  treeRow,
} from "./fixtures.ts";

const titleOf = (page: Page) => page.getByRole("textbox", { name: "Page title" });
const textOf = (page: Page) => page.getByRole("textbox", { name: "Text" });

test("a new Page is written in two windows at once, and is there after a reload", async ({
  app,
  window,
}) => {
  // A Project needs no repository to hold Pages.
  const nav = await addPlainProject(window, "Garden");
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Page" }).click();
  await expect(titleOf(window)).toBeFocused();
  await expect(treeRow(nav, "Untitled")).toBeVisible();
  // Without a pause: no letter after Enter is lost.
  await window.keyboard.type("Beds\nBeans by the fence");
  await expect(textOf(window)).toHaveText("Beans by the fence");
  await expect(treeRow(nav, "Beds")).toBeVisible();

  const { tab, browser } = await openBrowserTab(app);
  try {
    await tab.goto(new URL(new URL(window.url()).pathname, tab.url()).href);
    await expect(textOf(tab)).toHaveText("Beans by the fence");
    // Both in the one line, each at its own end of it.
    await textOf(tab).focus();
    await tab.keyboard.press("Home");
    await Promise.all([
      tab.keyboard.type("This year: ", { delay: 30 }),
      window.keyboard.type(", and peas behind", { delay: 30 }),
    ]);
    const both = "This year: Beans by the fence, and peas behind";
    await expect(textOf(window)).toHaveText(both);
    await expect(textOf(tab)).toHaveText(both);

    await window.reload();
    await expect(titleOf(window)).toHaveValue("Beds");
    await expect(textOf(window)).toHaveText(both);
    await expect(topBar(window)).toContainText("Beds");
  } finally {
    await browser.close();
  }
});

test("a Page dragged onto another is inside it, also after a reload", async ({ window }) => {
  const nav = await addPlainProject(window, "Garden");
  for (const title of ["Peas", "Beds", "Beans"]) {
    await pickInRow(window, "Garden", "New Page");
    await expect(titleOf(window)).toBeFocused();
    await window.keyboard.type(title);
    await expect(treeRow(nav, title)).toBeVisible();
  }
  const inBeds = nav.getByRole("list", { name: "In Beds" }).getByRole("link");

  // With a real pointer: onto the row, then between two that are in it.
  await treeRow(nav, "Peas").dragTo(treeRow(nav, "Beds"));
  await expect(inBeds).toHaveText(["Peas"]);
  await treeRow(nav, "Beans").dragTo(treeRow(nav, "Peas"), { targetPosition: { x: 40, y: 27 } });
  await expect(inBeds).toHaveText(["Peas", "Beans"]);
  await expect(topBar(window)).toContainText("Garden/Beds/Beans");

  await window.reload();
  await expect(inBeds).toHaveText(["Peas", "Beans"]);
  await expect(topBar(window)).toContainText("Garden/Beds/Beans");
});

test("what is typed and added without a connection outlives its tab, and gets into the Page once", async ({
  app,
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  await pickInRow(window, "Garden", "New Page");
  await expect(titleOf(window)).toBeFocused();
  await window.keyboard.type("Beds\nBeans");
  await expect(treeRow(nav, "Beds")).toBeVisible();

  const { tab, browser } = await openBrowserTab(app);
  try {
    const address = new URL(new URL(window.url()).pathname, tab.url()).href;
    const context = tab.context();
    // Two tabs at the Page, each with words of its own, and a third elsewhere.
    const [first, second] = [await context.newPage(), await context.newPage()];
    for (const page of [first, second]) {
      await page.goto(address);
      await expect(textOf(page)).toHaveText("Beans");
    }
    await context.setOffline(true);
    await first.bringToFront();
    await textOf(first).focus();
    await first.keyboard.press("End");
    await first.keyboard.type(" by the fence");
    await expect(first.getByText("Not sent yet, kept on this device")).toBeVisible();
    const drawn = await drawnIn(first, 60, 40);
    await first
      .locator("[data-page-files]")
      .setInputFiles({ name: "fence.png", mimeType: "image/png", buffer: drawn });
    await expect(textOf(first).getByText("Not sent yet", { exact: true })).toBeVisible();
    await expect.poll(() => first.evaluate<number>(filesKept)).toBe(1);
    await second.bringToFront();
    await textOf(second).focus();
    await second.keyboard.press("Home");
    await second.keyboard.type("Two rows: ");
    await textOf(window).focus();
    await window.keyboard.press("End");
    await window.keyboard.type("\nPeas");
    // Loom has these before the others, which another device shows: signed in as this one, and
    // without what the tabs keep.
    const cookies = await context.cookies();
    const elsewhere = await browser.newContext({ storageState: { cookies, origins: [] } });
    const online = await elsewhere.newPage();
    await online.goto(address);
    await expect(textOf(online).getByRole("paragraph")).toHaveText(["Beans", "Peas"]);
    await elsewhere.close();

    // One tab is closed before Loom can be reached: another sends what it had.
    await first.close();
    await context.setOffline(false);
    // A picture at the end has an empty line under it.
    const all = ["Two rows: Beans by the fence", "Peas", ""];
    for (const page of [window, second]) {
      await expect(textOf(page).getByRole("paragraph")).toHaveText(all, { timeout: 15_000 });
    }
    for (const page of [window, second]) {
      await expect.poll(() => widthIn(page, "fence.png")).toBe(60);
    }
    // Nothing is left to send again.
    const kept = `Object.keys(localStorage).filter((key) => key.startsWith("loom.unsent."))`;
    await expect.poll(() => tab.evaluate<string[]>(kept)).toEqual([]);
    await expect.poll(() => tab.evaluate<number>(filesKept)).toBe(0);
    await second.reload();
    await expect(textOf(second).getByRole("paragraph")).toHaveText(all);
  } finally {
    await browser.close();
  }
});

test("a deleted Page waits in the Trash, comes back as it was, and goes for good", async ({
  app,
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  await pickInRow(window, "Garden", "New Page");
  await expect(titleOf(window)).toBeFocused();
  await window.keyboard.type("Beds\nBeans by the fence");
  await expect(treeRow(nav, "Beds")).toBeVisible();

  const { tab, browser } = await openBrowserTab(app);
  try {
    const address = new URL(new URL(window.url()).pathname, tab.url()).href;
    await tab.goto(address);
    await expect(textOf(tab)).toHaveText("Beans by the fence");

    // Deleted in one window, restored where the other had it open.
    await pickInRow(window, "Beds", "Delete");
    await expect(window.getByText("Deleted “Beds”")).toBeVisible();
    await expect(treeRow(nav, "Beds")).toHaveCount(0);
    await expect(tab.getByText(/^In the Trash since today/)).toBeVisible();
    await tab.getByRole("button", { name: "Restore" }).click();
    await expect(textOf(tab)).toHaveText("Beans by the fence");
    await expect(treeRow(nav, "Beds")).toBeVisible();

    await pickInRow(window, "Beds", "Delete");
    await nav.getByRole("link", { name: "Trash" }).click();
    await window.getByRole("main").getByRole("button", { name: "More for Beds" }).click();
    await window.getByRole("menuitem", { name: "Delete for good" }).click();
    await window
      .getByRole("dialog", { name: "Delete “Beds” for good?" })
      .getByRole("button", { name: "Delete for good" })
      .click();
    await expect(window.getByText(/^Nothing in the Trash\./)).toBeVisible();
    await expect(tab.getByText("This Page is no longer in Loom.")).toBeVisible();
  } finally {
    await browser.close();
  }
});

test("what a Page says is found as soon as it is written, and opens there", async ({ window }) => {
  const nav = await addPlainProject(window, "Garden");
  const search = window.getByRole("dialog", { name: "Search", exact: true });
  const openSearch = async () => {
    await nav.getByRole("button", { name: /^Search/ }).click();
    await expect(search).toBeVisible();
  };

  // Nothing has that name: it becomes a Page's.
  await openSearch();
  await window.keyboard.type("Beds");
  await search.getByRole("option", { name: /^New Page “Beds”/ }).click();
  await expect(titleOf(window)).toHaveValue("Beds");
  await expect(textOf(window)).toBeFocused();
  await window.keyboard.type("Sow the beans in May\nStraße behind the greenhouse");
  await expect(textOf(window)).toContainText("greenhouse");
  await nav.getByRole("link", { name: "Home" }).click();
  await expect(textOf(window)).toBeHidden();

  // Words in any order, and without the signs a keyboard may lack.
  await openSearch();
  await window.keyboard.type("greenhouse strasse");
  await expect(search.getByRole("option").first()).toContainText("Straße behind the greenhouse");
  await window.keyboard.press("Enter");
  await expect(titleOf(window)).toHaveValue("Beds");
  const marked = () =>
    window.evaluate<string[]>(
      `[...(CSS.highlights.get("found") ?? [])].map((range) => range.toString())`,
    );
  await expect.poll(marked).toEqual(["Straße", "greenhouse"]);
  await textOf(window).click();
  await expect.poll(marked).toEqual([]);
});

/** The width of the picture as this window got it from the server. */
const widthIn = (page: Page, name = "beans.png") =>
  page.evaluate<number>(`(() => {
    const image = document.querySelector('.page-text img[alt="${name}"]');
    return image?.src.startsWith(location.origin) ? image.naturalWidth : 0;
  })()`);

/** A PNG of this size. */
async function drawnIn(page: Page, width: number, height: number): Promise<Buffer> {
  const drawn = await page.evaluate<string>(`(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [${width}, ${height}];
    canvas.getContext("2d").fillRect(0, 0, ${width}, ${height});
    return canvas.toDataURL("image/png").split(",")[1];
  })()`);
  return Buffer.from(drawn, "base64");
}

/** How many files this device keeps until they are sent. */
const filesKept = `new Promise((resolve) => {
  const open = indexedDB.open("loom");
  open.onsuccess = () => {
    const asked = open.result.transaction("files-to-send").objectStore("files-to-send").count();
    asked.onsuccess = () => (open.result.close(), resolve(asked.result));
  };
})`;

test("a link to a block opens its Page there, also after more was written above it", async ({
  app,
  window,
}) => {
  await addPlainProject(window, "Garden");
  await pickInRow(window, "Garden", "New Page");
  await expect(titleOf(window)).toBeFocused();
  const above = Array.from({ length: 60 }, (_, line) => `Line ${line + 1}`).join("\n");
  await window.keyboard.type(`Beds\n${above}\n## The right mix\nTwo parts brown\n`);
  const heading = window.getByRole("heading", { name: "The right mix" });
  await heading.hover();
  await window.getByRole("button", { name: "Move or change this block" }).click();
  await window.getByRole("menuitem", { name: "Copy link" }).click();
  await expect(window.getByText("Link copied")).toBeVisible();
  const copied = await window.evaluate<string>("navigator.clipboard.readText()");
  expect(copied).toMatch(/\/pages\/[^#]+#.+$/);
  await textOf(window).getByText("Line 1", { exact: true }).click();
  await window.keyboard.type(", and one more\nLine 0");

  const { tab, browser } = await openBrowserTab(app);
  try {
    const { pathname, hash } = new URL(copied);
    await tab.goto(new URL(`${pathname}${hash}`, tab.url()).href);
    await expect(tab.getByRole("heading", { name: "The right mix" })).toBeInViewport();
    await expect(tab.getByRole("heading", { name: "The right mix" })).toHaveAttribute(
      "data-led-to",
      "",
    );
  } finally {
    await browser.close();
  }
});

test("a picture and a PDF in a Page are there on another device, also after a reload", async ({
  app,
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Page" }).click();
  await expect(titleOf(window)).toBeFocused();
  await window.keyboard.type("Beds\nAlong the fence:");

  // Wider than Loom keeps one, so it is drawn anew before it is sent.
  const wide = await drawnIn(window, 3200, 800);
  await window.locator("[data-page-files]").setInputFiles([
    { name: "beans.png", mimeType: "image/png", buffer: wide },
    { name: "Seed order.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") },
  ]);
  await expect.poll(() => widthIn(window)).toBe(2560);

  // It opens in a window of its own, beside Loom.
  await window.getByRole("link", { name: "Seed order.pdf" }).click();
  const opened = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().map(({ webContents }) => webContents.getURL()),
    );
  await expect
    .poll(opened)
    .toContainEqual(expect.stringMatching(/\/attachments\/[0-9a-f]{64}\/Seed%20order\.pdf$/));

  const { tab, browser } = await openBrowserTab(app);
  try {
    await tab.goto(new URL(new URL(window.url()).pathname, tab.url()).href);
    await expect.poll(() => widthIn(tab)).toBe(2560);
    const pdf = tab.getByRole("link", { name: "Seed order.pdf" });
    const served = await tab.request.get(
      new URL((await pdf.getAttribute("href"))!, tab.url()).href,
    );
    expect(served.headers()["content-type"]).toBe("application/pdf");
    expect((await served.body()).toString()).toBe("%PDF-1.4");
    await window.reload();
    await expect.poll(() => widthIn(window)).toBe(2560);
  } finally {
    await browser.close();
  }
});

test("a Page is exported into a folder from the desktop app, and as one zip file from a browser", async ({
  app,
  window,
}) => {
  await addPlainProject(window, "Garden");
  await pickInRow(window, "Garden", "New Page");
  await expect(titleOf(window)).toBeFocused();
  await window.keyboard.type("Beds: 2027\nBeans by the fence");

  const { tab, browser } = await openBrowserTab(app);
  try {
    // Once it shows there, the server has it all.
    await tab.goto(new URL(new URL(window.url()).pathname, tab.url()).href);
    await expect(titleOf(tab)).toHaveValue("Beds: 2027");
    await expect(textOf(tab)).toHaveText("Beans by the fence");
    const text = "# Beds: 2027\n\nBeans by the fence\n";

    const folder = test.info().outputPath("exports");
    mkdirSync(folder, { recursive: true });
    await app.evaluate(({ dialog: system }, picked) => {
      system.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] });
    }, folder);
    await exportFrom(window, "Choose a folder…", "markdown");
    await expect(window.getByRole("dialog", { name: "Exported “Beds: 2027”" })).toBeVisible();
    const written = join(folder, "Beds- 2027", "Beds- 2027.md");
    expect(readFileSync(written, "utf8")).toBe(text);

    const download = tab.waitForEvent("download");
    await exportFrom(tab, "Save the zip file", "markdown");
    const file = await download;
    expect(file.suggestedFilename()).toBe("Beds- 2027.zip");
    const files = readZip(readFileSync(await file.path()));
    expect(files.get("Beds- 2027/Beds- 2027.md")?.toString()).toBe(text);
    await expect(tab.getByRole("dialog", { name: "Exported “Beds: 2027”" })).toBeVisible();
  } finally {
    await browser.close();
  }
});

test("a Page that was exported as a Loom file comes back as it was, and Undo takes it away", async ({
  app,
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  await pickInRow(window, "Garden", "New Page");
  await expect(titleOf(window)).toBeFocused();
  await window.keyboard.type("Beds\nBeans by the fence");
  const { tab, browser } = await openBrowserTab(app);
  try {
    await tab.goto(new URL(new URL(window.url()).pathname, tab.url()).href);
    await expect(textOf(tab)).toHaveText("Beans by the fence");
    const download = tab.waitForEvent("download");
    await exportFrom(tab, "Save the Loom file", "loom");
    const file = await download;
    expect(file.suggestedFilename()).toBe("Beds.loom");
    const path = test.info().outputPath("Beds.loom");
    await file.saveAs(path);

    await pickInRow(window, "Garden", "Import…");
    const dialog = window.getByRole("dialog", { name: "Import into Garden" });
    await dialog.getByLabel("Loom file or CSV file").setInputFiles(path);
    await dialog.getByRole("button", { name: "Import 1 Page" }).click();
    await expect(window.getByText("Imported 1 Page")).toBeVisible();
    await expect(nav.getByRole("link", { name: "Beds" })).toHaveCount(2);
    await expect(titleOf(window)).toHaveValue("Beds");
    await expect(textOf(window)).toHaveText("Beans by the fence");
    await window.getByRole("button", { name: "Undo" }).click();
    await expect(nav.getByRole("link", { name: "Beds" })).toHaveCount(1);
  } finally {
    await browser.close();
  }
});

/** "Export…" from the "…" of the Page that shows. */
async function exportFrom(page: Page, how: string, as: "loom" | "markdown"): Promise<void> {
  await topBar(page)
    .getByRole("button", { name: /^More for/ })
    .click();
  await page.getByRole("menuitem", { name: "Export…" }).click();
  if (as === "markdown") await page.getByRole("radio", { name: "To read without Loom" }).click();
  await page.getByRole("button", { name: how }).click();
}

test("an equation and a diagram are drawn under the server's own rules, and still after a reload", async ({
  window,
}) => {
  const refused: string[] = [];
  window.on("console", (message) => {
    if (/Content Security Policy/.test(message.text())) refused.push(message.text());
  });
  await addPlainProject(window, "Garden");
  await pickInRow(window, "Garden", "New Page");
  await expect(titleOf(window)).toBeFocused();
  await window.keyboard.type("Water\nA bed needs $\\pi r^2$ liters.\n/diagram");
  await expect(window.getByRole("option", { name: "Diagram" })).toBeVisible();
  await window.keyboard.press("Enter");
  const diagram = textOf(window).getByLabel("Diagram", { exact: true });
  await expect(diagram).toContainText("End");
  await expect(textOf(window).locator(".katex")).toBeVisible();

  await window.reload();
  await expect(diagram).toContainText("End");
  await expect(textOf(window).locator(".katex")).toBeVisible();
  // Its letters are KaTeX's own.
  expect(await window.evaluate(`document.fonts.check("16px KaTeX_Math")`)).toBe(true);
  expect(refused).toEqual([]);
});

test("blocks marked with the mouse stay marked, and no words are selected on the way", async ({
  window,
}) => {
  const nav = await addPlainProject(window, "Garden");
  await nav.getByRole("button", { name: "New", exact: true }).click();
  await window.getByRole("menuitem", { name: "Page" }).click();
  await expect(titleOf(window)).toBeFocused();
  await window.keyboard.type("Beds\nBeans by the fence\nPeas behind them\nSquash at the end");
  const lines = textOf(window).locator("p");
  await expect(lines).toHaveCount(3);
  const [first, last] = [(await lines.first().boundingBox())!, (await lines.last().boundingBox())!];
  // From beside the first line into the last, as a hand does it. From its end: on a small
  // screen, as GitHub's Windows machines have, the handles fill the room before the text.
  const from = first.x + first.width + 30;
  const by = (first.x + 230 - from) / 20;
  await window.mouse.move(from, first.y + 5);
  await window.mouse.down();
  const marked = textOf(window).locator("[data-marked]");
  const seen = [0];
  for (let step = 1; step <= 20; step += 1) {
    const [x, y] = [from + step * by, first.y + 5 + ((last.y - first.y) * step) / 20];
    await window.mouse.move(x, y);
    seen.push(await marked.count());
  }
  await window.mouse.up();
  await expect(marked).toHaveCount(3);
  // One block after the other, and none let go of again.
  expect(seen).toEqual(seen.toSorted());
  await expect(window.getByRole("toolbar", { name: "Selected text" })).toHaveCount(0);
});
