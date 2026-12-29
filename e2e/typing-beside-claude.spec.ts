// The person types in an empty Page while Claude adds to it: with real editors and a real
// keyboard, as a browser's own idea of where the caret is counts too.

import { basename } from "node:path";
import type { Page } from "@playwright/test";
import {
  addProject,
  expect,
  openBrowserTab,
  pickInRow,
  sidebar,
  startChat,
  test,
  treeRow,
} from "./fixtures.ts";

const titleOf = (page: Page) => page.getByRole("textbox", { name: "Page title" });
const textOf = (page: Page) => page.getByRole("textbox", { name: "Text" });

/** Lets nothing through to or from Loom while it is held, and all of it in order after that. */
async function lineOf(page: Page) {
  let waiting: (() => void)[] | null = null;
  const through = (send: () => void) => (waiting ? waiting.push(send) : send());
  await page.routeWebSocket(/.*/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => through(() => server.send(message)));
    server.onMessage((message) => through(() => socket.send(message)));
  });
  return {
    hold: () => void (waiting = []),
    release: () => {
      const all = waiting ?? [];
      waiting = null;
      for (const send of all) send();
    },
  };
}

test("words typed in an empty Page stay whole under what Claude adds there", async ({
  app,
  window,
  repo,
}) => {
  const path = await repo("garden");
  await addProject(window, path);
  const project = basename(path);
  const nav = await sidebar(window);
  const { tab, browser } = await openBrowserTab(app);
  try {
    const address = async (title: string) => {
      await pickInRow(window, project, "New Page");
      await expect(titleOf(window)).toBeFocused();
      await window.keyboard.type(title);
      await expect(treeRow(nav, title)).toBeVisible();
      return `/pages/${new URL(window.url()).pathname.split("/").at(-1)}`;
    };
    const claudeAdds = (page: string, words: string) =>
      startChat(
        window,
        project,
        [
          `loom read ${JSON.stringify({ page })}`,
          `loom edit ${JSON.stringify({ edits: [{ page, passages: [{ new: words }] }] })}`,
        ].join("\n"),
      );
    const opened = async (at: string) => {
      const page = await tab.context().newPage();
      const line = await lineOf(page);
      await page.goto(new URL(at, tab.url()).href);
      await textOf(page).click();
      return { page, line };
    };

    // The first letters are typed before Claude's list is heard of, and go out after it.
    const beds = await address("Beds");
    const [one, other] = [await opened(beds), await opened(beds)];
    await one.page.bringToFront();
    one.line.hold();
    await claudeAdds(beds, "- Beans\n- Peas");
    await expect(textOf(other.page).getByRole("listitem")).toHaveText(["Beans", "Peas"]);
    await one.page.keyboard.type("Mi");
    one.line.release();
    await expect(textOf(one.page).getByRole("listitem")).toHaveText(["Beans", "Peas"]);
    await one.page.keyboard.type("lk");
    for (const { page } of [one, other]) {
      await expect(textOf(page).getByRole("listitem")).toHaveText(["Beans", "Peas"]);
      await expect(textOf(page).locator("> p")).toHaveText(["Milk"]);
    }

    // The quote is there before the first letter.
    const paths = await address("Paths");
    const [first, second] = [await opened(paths), await opened(paths)];
    await claudeAdds(paths, "> Gravel");
    await first.page.bringToFront();
    await expect(textOf(first.page).getByRole("blockquote")).toHaveText("Gravel");
    await first.page.keyboard.type("Milk");
    for (const { page } of [first, second]) {
      await expect(textOf(page).getByRole("blockquote")).toHaveText("Gravel");
      await expect(textOf(page).locator("> p")).toHaveText(["Milk"]);
    }
  } finally {
    await browser.close();
  }
});
