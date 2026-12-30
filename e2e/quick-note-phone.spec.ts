// The Quick note's page behind its own icon on a phone (ticket #103): kept there, so that it
// opens while the computer is asleep; what is saved then waits, and is sent once each. The
// server runs without the desktop app, so that a test can put it to sleep and update it.

import { cpSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test as base, type BrowserContext, type Page } from "@playwright/test";
import { keptPageWorker } from "../apps/web/scripts/kept-page.ts";
import { PageWindow } from "../apps/server/src/testing/page-window.ts";
import { fallAsleep, wakeUp } from "../apps/server/src/testing/process-sleep.ts";
import { spawnServer, type SpawnedServer } from "../apps/server/src/testing/spawn-server.ts";
import { connectClient, type WsClient } from "../apps/server/src/testing/ws-client.ts";

const size = { width: 360, height: 780 };
const phone = { viewport: size, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

class Loom {
  readonly #webRoot = mkdtempSync(join(tmpdir(), "loom-e2e-web-"));
  readonly #dataDir = mkdtempSync(join(tmpdir(), "loom-e2e-"));
  server!: SpawnedServer;
  desk!: WsClient;
  #sleeps = false;

  async start(): Promise<void> {
    cpSync(join(import.meta.dirname, "../apps/web/dist"), this.#webRoot, { recursive: true });
    await this.wake();
  }

  /** The computer sleeps: whoever calls gets no answer, and no error either. */
  async sleep(): Promise<void> {
    await fallAsleep(this.server.child.pid!);
    this.#sleeps = true;
  }

  async wake(): Promise<void> {
    if (this.#sleeps) {
      await wakeUp(this.server.child.pid!);
      this.#sleeps = false;
      return;
    }
    this.server = await spawnServer(["--web-root", this.#webRoot], { dataDir: this.#dataDir });
    this.desk = await connectClient(this.server);
  }

  /** Loom ends, as for an update, or because nobody started it. */
  async stop(): Promise<void> {
    this.desk?.close();
    await this.server.stop();
  }

  /** Another build takes the place of this one: every file of the page has another content. */
  update(called: string): void {
    const at = (path: string) => join(this.#webRoot, path);
    const page = readFileSync(at("quick-note/index.html"), "utf8");
    const script = /\/assets\/quick-note-page-[^"]+\.js/.exec(page)![0];
    const newScript = `/assets/quick-note-page-${called}.js`;
    renameSync(at(script), at(newScript));
    writeFileSync(
      at(newScript),
      `${readFileSync(at(newScript), "utf8")}\ndocument.body.dataset.script = "${called}";`,
    );
    const newPage = page
      .replace(script, newScript)
      .replace(/<body[^>]*>/, `<body data-page="${called}">`);
    writeFileSync(at("quick-note/index.html"), newPage);
    const worker = readFileSync(at("quick-note/sw.js"), "utf8");
    const listed = Object.keys(
      (JSON.parse(/^const kept = (\{.+?\n\});/s.exec(worker)![1]!) as { files: object }).files,
    );
    const files = listed.map((path) => {
      const address = path === script ? newScript : path;
      return [address, readFileSync(at(address.replace(/\/$/, "/index.html")))] as const;
    });
    writeFileSync(at("quick-note/sw.js"), keptPageWorker(new Map(files)));
    const loom = readFileSync(at("index.html"), "utf8");
    writeFileSync(at("index.html"), loom.replace(/<body[^>]*>/, `<body data-page="${called}">`));
  }

  /** The build broke off: its script isn't the one its page was made with. */
  spoil(called: string): void {
    writeFileSync(join(this.#webRoot, `assets/quick-note-page-${called}.js`), "half of it");
  }

  async signIn(context: BrowserContext): Promise<Page> {
    const tab = await context.newPage();
    await tab.goto(`${this.server.origin}/login#${await this.server.loginCode()}`);
    await tab.waitForURL((url) => url.pathname !== "/login");
    await expect(tab.locator("#root > *").first()).toBeVisible();
    return tab;
  }

  /** The words of today's note. */
  async todaysNote(): Promise<string> {
    const today = await this.desk.client.dailyNotes.openToday();
    const open = new PageWindow(this.desk, today!.id);
    await expect.poll(() => open.isOpen).toBe(true);
    return open.text;
  }

  async end(): Promise<void> {
    if (this.#sleeps) await this.wake();
    if (this.server?.child.exitCode === null) await this.stop();
    for (const dir of [this.#webRoot, this.#dataDir]) {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }
}

const test = base.extend<{ loom: Loom; device: BrowserContext }>({
  // oxlint-disable-next-line no-empty-pattern
  loom: async ({}, use) => {
    const loom = new Loom();
    try {
      await loom.start();
      await use(loom);
    } finally {
      await loom.end();
    }
  },
  // oxlint-disable-next-line no-empty-pattern
  device: async ({}, use) => {
    const browser = await chromium.launch();
    await use(await browser.newContext(phone));
    await browser.close();
  },
});

const box = (page: Page) => page.getByRole("textbox", { name: "Note" });
const waiting = (page: Page) =>
  page.getByRole("region", { name: /^(Waiting on|Sending from) this phone/ });

/** Opens the page as its icon does. */
async function openIcon(loom: Loom, device: BrowserContext): Promise<Page> {
  const page = await device.newPage();
  await page.goto(`${loom.server.origin}/quick-note/`, { waitUntil: "commit" });
  await expect(box(page)).toBeVisible();
  return page;
}

/** Which builds the page and its script are of, as `Loom.update` calls them. */
const madeOf = (page: Page) =>
  page.evaluate<(string | undefined)[]>(
    "[document.body.dataset.page, document.body.dataset.script]",
  );

/** Signs in, opens the page for the first time, and waits until the phone keeps it. */
async function installed(loom: Loom, device: BrowserContext): Promise<void> {
  const tab = await loom.signIn(device);
  await tab.close();
  const page = await openIcon(loom, device);
  // It is new, so nothing takes it from the person while the phone comes to keep it.
  await page.evaluate("document.body.dataset.opened = 'once'");
  await expect
    .poll(() => page.evaluate("navigator.serviceWorker.controller?.scriptURL"))
    .toBe(`${loom.server.origin}/quick-note/sw.js`);
  await expect(page.locator("body[data-opened=once]")).toBeVisible();
  await page.close();
}

async function save(page: Page, words: string): Promise<void> {
  await box(page).fill(words);
  await page.getByRole("button", { name: "Save" }).tap();
  await expect(box(page)).toHaveValue("");
}

test("what is saved while the computer sleeps waits on the phone, and is sent once, photos included", async ({
  loom,
  device,
}) => {
  const { id: projectId } = await loom.desk.client.project.add({ name: "Moving" });
  await loom.desk.client.dailyNotes.keepIn({ projectId });
  await installed(loom, device);

  await loom.sleep();
  // Not one request reaches the computer, and the box is there at once.
  const page = await openIcon(loom, device);
  await save(page, "Ask the landlord");
  await expect(waiting(page)).toContainText("Waiting on this phone: 1");
  await page
    .locator("input[type=file]")
    .setInputFiles(join(import.meta.dirname, "../apps/web/public/icons/icon-512.png"));
  await expect(page.getByRole("list", { name: "Files" })).toContainText("icon-512.png");
  await save(page, "The meter");
  await expect(waiting(page)).toContainText("Waiting on this phone: 2");
  await expect(waiting(page).getByRole("listitem").last()).toContainText("1 photo");
  // Nothing else of Loom opens.
  const other = await device.newPage();
  await expect(other.goto(loom.server.origin, { timeout: 1500 })).rejects.toThrow(/Timeout/);
  await other.close();

  // They outlive the page, and wait in every window.
  await page.close();
  const [one, two] = [await openIcon(loom, device), await openIcon(loom, device)];
  await expect(waiting(one)).toContainText("Waiting on this phone: 2");
  await expect(waiting(two)).toContainText("Waiting on this phone: 2");

  await loom.wake();
  for (const each of [one, two]) await expect(waiting(each)).toBeHidden({ timeout: 40_000 });
  expect(await loom.todaysNote()).toMatch(/^\d\d:\d\d Ask the landlord\n\d\d:\d\d The meter(\n|$)/);
  const words = await loom.todaysNote();
  expect(words.match(/Ask the landlord/g)).toHaveLength(1);
  expect(words.match(/The meter/g)).toHaveLength(1);
  const { attachments } = await arrived(loom, one);
  expect(attachments).toEqual(["here"]);
});

/** How the photo in today's note stands with the server. */
async function arrived(loom: Loom, page: Page): Promise<{ attachments: string[] }> {
  const today = await loom.desk.client.dailyNotes.openToday();
  const open = new PageWindow(loom.desk, today!.id);
  await expect.poll(() => open.isOpen).toBe(true);
  const ids = [...new Set(JSON.stringify(open.state.doc.toJSON()).match(/[0-9a-f]{64}/g) ?? [])];
  const states = await loom.desk.client.attachment.states({ ids });
  await page.close();
  return { attachments: states.map(({ state }) => state) };
}

test("a file that was cut off half way, and a reload then, goes on from there", async ({
  loom,
  device,
}) => {
  const { id: projectId } = await loom.desk.client.project.add({ name: "Moving" });
  await loom.desk.client.dailyNotes.keepIn({ projectId });
  await installed(loom, device);
  const page = await openIcon(loom, device);
  const from: number[] = [];
  let isCut = true;
  await page.route("**/attachments/**", (route) => {
    const at = Number(new URL(route.request().url()).searchParams.get("at"));
    if (isCut && at >= 2 * 1024 * 1024) return route.abort("connectionreset");
    from.push(at / 1024 / 1024);
    return route.continue();
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "plan.dwg",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(4 * 1024 * 1024, "plan"),
  });
  await expect(page.getByRole("list", { name: "Files" })).toContainText("plan.dwg");
  await save(page, "The plan");
  // Its words are there, and it still waits.
  await expect(page.getByText("Saved to today")).toBeVisible();
  await expect(waiting(page)).toContainText("still on the way to its Page");
  await page.reload();
  await expect(waiting(page)).toContainText("The plan");
  expect(from).toEqual([0, 1]);
  isCut = false;
  await expect(waiting(page)).toBeHidden({ timeout: 40_000 });
  expect(from).toEqual([0, 1, 2, 3]);
  expect((await loom.todaysNote()).match(/The plan/g)).toHaveLength(1);
  expect((await arrived(loom, page)).attachments).toEqual(["here"]);
});

test("an update replaces the kept page as a whole, and no tab of Loom comes from the phone", async ({
  loom,
  device,
}) => {
  await installed(loom, device);
  expect(await madeOf(await openIcon(loom, device))).toEqual([undefined, undefined]);

  // Without a connection after the update, the page from before opens, whole.
  loom.update("second");
  await loom.stop();
  const old = await openIcon(loom, device);
  expect(await madeOf(old)).toEqual([undefined, undefined]);
  await save(old, "From the old page");
  for (const page of device.pages()) await page.close();

  // With one, the new one takes its place while the page is untouched, and stays without Loom.
  await loom.wake();
  const page = await openIcon(loom, device);
  await expect.poll(() => madeOf(page).catch(() => null)).toEqual(["second", "second"]);
  await expect(waiting(page)).toContainText("From the old page");

  // One that is half there never does: the script isn't the one the new page was made with.
  loom.update("third");
  loom.spoil("third");
  await page.reload();
  await page.waitForTimeout(1500);
  expect(await madeOf(page)).toEqual(["second", "second"]);
  await page.close();

  // Loom itself comes from the server, each time, and nothing of it is kept.
  const tab = await device.newPage();
  const fromPhone: string[] = [];
  tab.on("response", (response) => {
    if (response.fromServiceWorker()) fromPhone.push(response.url());
  });
  await tab.goto(loom.server.origin);
  await expect(tab.getByRole("banner")).toBeVisible();
  expect(await madeOf(tab)).toEqual(["third", undefined]);
  expect(fromPhone).toEqual([]);
  const kept = await tab.evaluate<string[]>(`(async () => {
    const files = [];
    for (const name of await caches.keys()) {
      for (const { url } of await (await caches.open(name)).keys()) files.push(new URL(url).pathname);
    }
    return files.toSorted();
  })()`);
  expect(kept).toEqual([
    expect.stringMatching(/^\/assets\/inter-latin-ext-wght-normal-.+\.woff2$/),
    expect.stringMatching(/^\/assets\/inter-latin-wght-normal-.+\.woff2$/),
    expect.stringMatching(/^\/assets\/quick-note-page-.+\.css$/),
    "/assets/quick-note-page-second.js",
    "/first-paint.js",
    "/quick-note/",
  ]);
  await loom.stop();
  await expect(tab.reload()).rejects.toThrow(/ERR_CONNECTION_REFUSED/);
  await expect(openIcon(loom, device).then(madeOf)).resolves.toEqual(["second", "second"]);
});

test("what is being written isn't disturbed by an update, and goes on in the new page", async ({
  loom,
  device,
}) => {
  await installed(loom, device);
  const page = await openIcon(loom, device);
  await box(page).tap();
  await box(page).fill("Half a tho");
  loom.update("second");
  await page.evaluate("navigator.serviceWorker.getRegistration().then((kept) => kept.update())");
  await expect
    .poll(() =>
      page.evaluate("navigator.serviceWorker.getRegistration().then((kept) => !!kept.waiting)"),
    )
    .toBe(true);
  await box(page).pressSequentially("ught");
  await expect(box(page)).toHaveValue("Half a thought");
  expect(await page.evaluate("document.body.dataset.page")).toBeUndefined();
  await page.close();
  const next = await openIcon(loom, device);
  expect(await next.evaluate("document.body.dataset.page")).toBe("second");
  await expect(box(next)).toHaveValue("Half a thought");
});

/** As if the person came back to it: nothing is touched since. */
const comesIntoSight = (page: Page) =>
  page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");

test("after an update every open page is replaced, each once nothing in it is touched", async ({
  loom,
  device,
}) => {
  await installed(loom, device);
  const [one, two] = [await openIcon(loom, device), await openIcon(loom, device)];
  await box(two).tap();
  await box(two).fill("Half a thought");
  loom.update("second");
  await comesIntoSight(one);
  await expect.poll(() => madeOf(one).catch(() => null)).toEqual(["second", "second"]);
  // Nobody takes the other from under the person's fingers. It says so, and goes when asked.
  await expect(two.getByText("A new version of Quick note is here")).toBeVisible();
  expect(await madeOf(two)).toEqual([undefined, undefined]);
  await two.getByRole("button", { name: "Open it now" }).tap();
  await expect.poll(() => madeOf(two).catch(() => null)).toEqual(["second", "second"]);
  await expect(box(two)).toHaveValue("Half a thought");

  // Untouched, both go by themselves, whichever began.
  for (const page of [one, two]) await comesIntoSight(page);
  loom.update("third");
  await comesIntoSight(one);
  for (const page of [one, two]) {
    await expect.poll(() => madeOf(page).catch(() => null)).toEqual(["third", "third"]);
  }
});

test("a page with a photo that is kept nowhere yet stays until Loom has it", async ({
  loom,
  device,
}) => {
  await installed(loom, device);
  // The phone has no room for files.
  await device.addInitScript(`{
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value) {
      if (this.name === "files-to-send") throw new DOMException("No room", "QuotaExceededError");
      return put.call(this, value);
    };
  }`);
  const page = await openIcon(loom, device);
  await page.route("**/attachments/**", (route) => route.abort("connectionreset"));
  await page
    .locator("input[type=file]")
    .setInputFiles(join(import.meta.dirname, "../apps/web/public/icons/icon-512.png"));
  await expect(page.getByText(/^This device has no room to keep icon-512\.png\./)).toBeVisible();
  loom.update("second");
  await comesIntoSight(page);
  await expect(page.getByText("A new version of Quick note is here")).toBeVisible();
  await expect(page.getByText(/Leave this page open until it is/)).toBeVisible();
  await expect(page.getByRole("list", { name: "Files" })).toContainText("icon-512.png");
  expect(await madeOf(page)).toEqual([undefined, undefined]);

  await page.unroute("**/attachments/**");
  await expect
    .poll(() => madeOf(page).catch(() => null), { timeout: 40_000 })
    .toEqual(["second", "second"]);
  await expect(page.getByRole("list", { name: "Files" })).toContainText("icon-512.png");
});

test("a phone that is signed out keeps its notes until it is signed in again, and Loom sends them", async ({
  loom,
  device,
}) => {
  const { client } = loom.desk;
  const { id: projectId } = await client.project.add({ name: "Moving" });
  await client.dailyNotes.keepIn({ projectId });
  const { id: databaseId } = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: null,
    title: "Jobs",
    database: true,
  });
  await client.database.addProperty({ databaseId, type: "status" });
  await installed(loom, device);
  const page = await openIcon(loom, device);
  await expect(page.getByRole("button", { name: "Task" })).toBeVisible();

  const devices = await client.device.list();
  const { value } = await devices.next();
  for (const { id } of (value as { data: { id: string }[] }).data)
    await client.device.revoke({ id });
  await expect(page.getByText("This phone is signed out")).toBeVisible({ timeout: 15_000 });
  // Nor does it know the Databases any longer.
  await expect(page.getByRole("button", { name: "Task" })).toBeHidden();
  await save(page, "Ask the landlord");
  await expect(waiting(page)).toContainText("Waiting on this phone: 1");
  await page.close();
  await expect(waiting(await openIcon(loom, device))).toContainText("Waiting on this phone: 1");
  for (const each of device.pages()) await each.close();

  const tab = await loom.signIn(device);
  await expect(tab.getByText("A quick note that waited on this device is saved")).toBeVisible();
  expect(await loom.todaysNote()).toMatch(/^\d\d:\d\d Ask the landlord$/);
});

test("an answer that is lost doesn't write a note twice", async ({ loom, device }) => {
  const { id: projectId } = await loom.desk.client.project.add({ name: "Moving" });
  await loom.desk.client.dailyNotes.keepIn({ projectId });
  await installed(loom, device);
  const page = await openIcon(loom, device);
  let written = 0;
  await page.route("**/rpc/quickNote/write", async (route) => {
    written += 1;
    if (written > 1) return route.continue();
    await route.fetch();
    return route.abort("connectionreset");
  });
  await save(page, "Ask the landlord");
  await expect(page.getByText("Saved to today")).toBeVisible({ timeout: 15_000 });
  expect(written).toBe(2);
  expect(await loom.todaysNote()).toMatch(/^\d\d:\d\d Ask the landlord$/);
  // The way to it leads into Loom.
  await page.getByRole("button", { name: "Open" }).tap();
  await expect(page).toHaveURL(/\/pages\//);
});

test("Chrome finds it installable, as an app of its own beside Loom", async ({ loom, device }) => {
  await installed(loom, device);
  const page = await openIcon(loom, device);
  const devtools = await device.newCDPSession(page);
  const { errors, manifest } = (await devtools.send("Page.getAppManifest")) as {
    errors: unknown[];
    manifest?: { name?: string; startUrl?: string; scope?: string };
  };
  expect(errors).toEqual([]);
  expect(manifest?.name).toBe("Quick note");
  expect(new URL(manifest?.startUrl ?? "").pathname).toBe("/quick-note/");
  expect(new URL(manifest?.scope ?? "").pathname).toBe("/quick-note/");
  const { installabilityErrors } = await devtools.send("Page.getInstallabilityErrors");
  expect(installabilityErrors).toEqual([]);
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBeLessThanOrEqual(360);
});
