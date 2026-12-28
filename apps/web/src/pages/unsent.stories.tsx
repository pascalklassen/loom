import { expect, spyOn, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import {
  type Canvas,
  caretIn,
  kept,
  type Loaded,
  serverOf,
  textOf,
  titleOf,
  writingOn,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { useConnection } from "../rpc/connection.ts";
import {
  docOf,
  line,
  lineWith,
  linkTo,
  samplePage,
  type SamplePageServer,
  type SamplePageServers,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";
import { sendKept } from "./unsent.ts";
import { useUnsent } from "./unsent-store.ts";

// What is typed while Loom can't be reached: kept on this device, and sent later.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage("9a000000-0000-4000-8000-000000000071", "What to plant in March", 50);
const doc = docOf(
  line("Peas go in first, along the fence."),
  line("Everything else waits until the soil is warm."),
);
const goneId = "9a000000-0000-4000-8000-000000000072";
const phone = { viewport: { value: "phone" } };
const notSent = "Not sent yet, kept on this device";

/** What an earlier run left would be sent here. */
function nothingKept(pageId: string): void {
  for (const key of Object.keys(localStorage))
    if (key.includes(pageId)) localStorage.removeItem(key);
  useUnsent.setState({ waiting: new Set(), trouble: null, undelivered: {} });
}

const onThePage = writingOn(page, doc);
const written = {
  ...onThePage,
  beforeEach: [
    onThePage.beforeEach,
    () => nothingKept(page.id),
    // What a story leaves unsent is sent as it ends, not in the next one.
    ({ loaded }: { loaded: Loaded }) =>
      () => {
        serverOf(loaded, page.id).reachable = true;
      },
  ],
};

function drop(loaded: Loaded): SamplePageServer {
  const server = serverOf(loaded, page.id);
  server.reachable = false;
  useConnection.setState({ open: false });
  return server;
}

async function typeAtTheEnd(canvas: Canvas, keyboard: (keys: string) => Promise<void>) {
  const text = await textOf(canvas);
  const first = await within(text).findByText("Peas go in first, along the fence.");
  caretIn(first, first.textContent.length);
  await keyboard(" Beans after them.");
}

/** Waits for the notice, which moves nothing on the page. */
async function saysNotSent(canvas: Canvas) {
  const title = await titleOf(canvas);
  const before = title.getBoundingClientRect().toJSON();
  const notice = await canvas.findByText(notSent);
  await expect(notice.closest("[role=status]")).toBeVisible();
  await expect(title.getBoundingClientRect().toJSON()).toEqual(before);
  return notice.getBoundingClientRect();
}

/** The connection is gone and the person writes on: after three seconds the bar says where it is. */
export const NotSentYet = meta.story({
  ...written,
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    const droppedAt = performance.now();
    drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    const notice = await saysNotSent(canvas);
    await expect(performance.now() - droppedAt).toBeGreaterThan(2_900);
    await expect(notice.bottom).toBeLessThanOrEqual(
      canvas.getByRole("banner").getBoundingClientRect().bottom,
    );
    // A title and an icon wait with it, and typing goes on.
    await userEvent.click(canvas.getByRole("button", { name: "Change the icon" }));
    await userEvent.keyboard("tulip{ArrowDown}{Enter}");
    await expect(canvas.getByRole("button", { name: "Change the icon" })).toHaveTextContent("🌷");
    await userEvent.type(await titleOf(canvas), " and April");
    await expect(await titleOf(canvas)).toHaveValue("What to plant in March and April");
    await expect(canvas.getByText(notSent)).toBeVisible();
  },
});

/** On a phone it hangs below the bar. */
export const NotSentYetOnAPhone = meta.story({
  ...written,
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    const notice = await saysNotSent(canvas);
    await expect(notice.top).toBeGreaterThanOrEqual(
      canvas.getByRole("banner").getBoundingClientRect().bottom,
    );
  },
});

/** Loom is back: what was typed is in the Page, beside what someone else wrote there meanwhile. */
export const Sent = meta.story({
  ...written,
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    const server = drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    await userEvent.type(await titleOf(canvas), " and April");
    await canvas.findByText(notSent);
    await expect(server.title).toBe("What to plant in March");
    server.typeElsewhere(" So do the seedlings.");
    server.reachable = true;
    useConnection.setState({ open: true });
    await kept(
      loaded,
      page.id,
      "Peas go in first, along the fence. Beans after them.\nEverything else waits until the soil is warm. So do the seedlings.",
    );
    await waitFor(() => expect(server.title).toBe("What to plant in March and April"));
    await waitFor(() => expect(canvas.queryByText(notSent)).toBeNull());
    // Nothing of it is left on the device.
    await expect(Object.keys(localStorage).filter((key) => key.includes(page.id))).toEqual([]);
  },
});

/** The device has no room: Loom takes no more until it is reached again, and says so. */
export const NoRoomToKeepIt = meta.story({
  ...written,
  beforeEach: [
    ...written.beforeEach,
    () => {
      const { setItem } = Storage.prototype;
      const full = spyOn(Storage.prototype, "setItem").mockImplementation(function (
        this: Storage,
        key,
        value,
      ) {
        if (key.includes(page.id)) throw new DOMException("Full", "QuotaExceededError");
        setItem.call(this, key, value);
      });
      return () => full.mockRestore();
    },
  ],
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    await expect(await canvas.findByText(/no room left to keep what you type/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Copy the text" })).toBeVisible();
    await waitFor(() => expect(text).toHaveAttribute("contenteditable", "false"));
    await expect(await titleOf(canvas)).toHaveAttribute("readonly");
    await expect(await canvas.findByText("Not sent yet")).toBeVisible();
  },
});

/** Once it is sent, there is nothing to keep, and typing goes on. */
export const NoRoomUntilItIsSent = NoRoomToKeepIt.extend({
  play: async ({ canvas, loaded, userEvent }) => {
    const text = await textOf(canvas);
    const server = drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    await waitFor(() => expect(text).toHaveAttribute("contenteditable", "false"));
    server.reachable = true;
    useConnection.setState({ open: true });
    await waitFor(() => expect(server.text).toContain("Beans after them."));
    await waitFor(() => expect(text).toHaveAttribute("contenteditable", "true"));
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
});

/** The browser threw away what was kept: it is kept again, and the person hears of it. */
export const ThrownAwayByTheBrowser = meta.story({
  ...written,
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    const entry = await waitFor(() => {
      const found = Object.keys(localStorage).find((key) => key.includes(page.id));
      expect(found).toBeDefined();
      return found!;
    });
    localStorage.removeItem(entry);
    await expect(await canvas.findByText(/threw away what Loom had kept/)).toBeVisible();
    await expect(localStorage.getItem(entry)).toContain("Beans after them.");
    await expect(await textOf(canvas)).toHaveAttribute("contenteditable", "true");
  },
});

/** The Page was deleted for good before what was typed got there: its words are here to copy. */
export const GoneForGood = meta.story({
  ...appAt(`/pages/${goneId}`),
  beforeEach: [
    seeded((queryClient) => {
      const undo = seedSidebar(queryClient);
      queryClient.setQueryData(pagesQuery.queryKey, [page]);
      return undo;
    }),
    () => nothingKept(goneId),
    ({ loaded }: { loaded: Loaded }) => {
      const text = docOf(
        lineWith("Peas go in first, see ", linkTo(page.id), "."),
        line("Squash needs a bed of its own."),
      );
      const entry = `loom.unsent.${goneId}.${crypto.randomUUID()}`;
      const left = {
        format: 1,
        client: "a tab that was closed",
        called: "Beds",
        title: "Beds for next year",
        text: {
          version: 3,
          before: docOf(line("")),
          steps: [{ stepType: "replace", from: 0, to: 2, slice: { content: text.content } }],
          after: text,
        },
      };
      localStorage.setItem(entry, JSON.stringify(left));
      const servers = loaded.pageServers as SamplePageServers;
      servers.of(goneId).isGone = true;
      sendKept(servers.of, () => {});
      return () => localStorage.removeItem(entry);
    },
  ],
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("This Page is no longer in Loom.")).toBeVisible();
    const words = await canvas.findByText(/Squash needs a bed of its own/);
    await expect(words.textContent).toBe(
      "Beds for next year\nPeas go in first, see What to plant in March.\nSquash needs a bed of its own.",
    );
    await expect(canvas.getByRole("button", { name: "Copy" })).toBeVisible();
    // Taken off the device, with a way back.
    await userEvent.click(canvas.getByRole("button", { name: "Remove from this device" }));
    await waitFor(() => expect(canvas.queryByText(/Squash needs/)).toBeNull());
    const toast = within(document.body);
    await userEvent.click(await toast.findByRole("button", { name: "Undo" }));
    await expect(await canvas.findByText(/Squash needs/)).toBeVisible();
  },
});

/** The same on a phone. */
export const GoneForGoodOnAPhone = GoneForGood.extend({
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Squash needs a bed of its own/)).toBeVisible();
  },
});
