import type { QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { expect, screen, spyOn, waitFor, within } from "storybook/test";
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
import { keyboardUp } from "../../.storybook/touch.ts";
import { chatsChangingPages } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { sampleBackups } from "../../.storybook/story-data.ts";
import { picture } from "../attachments/attachment-samples.ts";
import { backupsQuery } from "../backups/backups-query.ts";
import { useConnection } from "../rpc/connection.ts";
import { seedHistory } from "./history-samples.ts";
import {
  docOf,
  line,
  lineWith,
  linkTo,
  samplePage,
  SamplePageServer,
  type SamplePageServers,
} from "./page-samples.ts";
import { pagesQuery } from "./pages-query.ts";
import { sayNotSent } from "./start-sending-kept.ts";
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

const keptOf = (pageId: string) => Object.keys(localStorage).filter((key) => key.includes(pageId));

/** The Pages whose entries of an earlier run are gone. */
const cleared = new Set<string>();
/**
 * What an earlier run left would be sent here. What a story of this run left goes by
 * itself: taken from its copy, it would look as if the browser had thrown it away.
 */
function nothingKept(pageId: string): void {
  if (!cleared.has(pageId)) for (const key of keptOf(pageId)) localStorage.removeItem(key);
  cleared.add(pageId);
}

/** The framework puts it on the story's context. */
const routerOf = (context: object) => (context as { tanstackRouter: AnyRouter }).tanstackRouter;

/** Before a story about what goes wrong with keeping: what the ones before it left is sent. */
async function othersAreSent(): Promise<void> {
  await waitFor(() => expect(useUnsent.getState().waiting.size).toBe(0), { timeout: 8000 });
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

/** Claude writes on it too, which on a phone gives way to what isn't sent: both hang in one place. */
export const NotSentYetWhileClaudeIsEditingOnAPhone = meta.story({
  ...written,
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    await othersAreSent();
    const editing = { ...chatsChangingPages.changing.session, editing: [page.id] };
    (loaded.queryClient as QueryClient).setQueryData(sessionsQuery.queryKey, (sessions = []) => [
      ...sessions,
      editing,
    ]);
    const claude = await canvas.findByRole("link", { name: "Claude is editing" });
    await waitFor(() => expect(claude).toBeVisible(), { timeout: 8000 });
    drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    await saysNotSent(canvas);
    // Each of the two counts its three seconds by itself.
    await waitFor(() => expect(claude).not.toBeVisible());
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
    await waitFor(() => expect(keptHere()).toEqual([]));
  },
});

/** What the notice may not lie on, nor what lies on it. */
async function expectApart(...elements: HTMLElement[]): Promise<void> {
  const [a, b] = elements.map((element) => element.getBoundingClientRect()) as [DOMRect, DOMRect];
  await expect(
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
  ).toBe(true);
}

/** At a width of its own. */
const windowOf = (width: number) => ({
  parameters: {
    ...written.parameters,
    viewport: {
      options: {
        "small-window": {
          name: `${width} wide`,
          styles: { width: `${width}px`, height: "700px" },
          type: "desktop" as const,
        },
      },
    },
  },
  globals: { viewport: { value: "small-window" } },
});

/** With the history open the notice is in the bar, and not on its Close. */
export const NotSentYetWithTheHistory = meta.story({
  ...written,
  ...windowOf(1100),
  beforeEach: [
    ...written.beforeEach,
    ({ loaded }: { loaded: Loaded }) =>
      seedHistory(loaded.queryClient as QueryClient, page, serverOf(loaded, page.id), [
        { at: new Date(2026, 11, 14, 9, 5), content: { title: page.title, doc } },
      ]),
  ],
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    await canvas.findByText(notSent);
    await userEvent.click(
      within(canvas.getAllByRole("banner")[0]!).getByRole("button", { name: /^More for/ }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "History" }));
    const close = await canvas.findByRole("button", { name: "Close the history" });
    await expectApart(canvas.getByText(notSent), close);
    await expectApart(canvas.getByText(notSent), canvas.getByRole("heading", { name: "History" }));
  },
});

/** On a phone the history starts below the notice. */
export const NotSentYetWithTheHistoryOnAPhone = NotSentYetWithTheHistory.extend({
  globals: phone,
});

/** Beside Find in Page the notice is in the bar. */
export const NotSentYetWhileFinding = meta.story({
  ...written,
  ...windowOf(1000),
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    await canvas.findByText(notSent);
    await userEvent.click(
      within(canvas.getAllByRole("banner")[0]!).getByRole("button", { name: /^More for/ }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Find in Page/ }));
    const find = await canvas.findByRole("search", { name: "Find in Page" });
    await expectApart(canvas.getByText(notSent), find);
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
});

/** On a phone Find in Page is below the notice. */
export const NotSentYetWhileFindingOnAPhone = NotSentYetWhileFinding.extend({
  globals: phone,
});

const noRoom = {
  ...written,
  beforeEach: [
    othersAreSent,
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
};

/** All of it arrives at once: with no room to keep it the Page takes no more after a second. */
const inOneGo = async (words: string): Promise<void> => {
  document.execCommand("insertText", false, words);
};

/** The device has no room: Loom takes no more until it is reached again, and says so. */
export const NoRoomToKeepIt = meta.story({
  ...noRoom,
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    drop(loaded);
    await typeAtTheEnd(canvas, inOneGo);
    await expect(await canvas.findByText(/no room left to keep what you type/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Copy what wasn't sent" })).toBeVisible();
    await waitFor(() => expect(text).toHaveAttribute("contenteditable", "false"));
    await expect(await titleOf(canvas)).toHaveAttribute("readonly");
    await expect(await canvas.findByText("Not sent yet")).toBeVisible();
  },
});

/** Once it is sent, there is nothing to keep, and typing goes on. */
export const NoRoomUntilItIsSent = NoRoomToKeepIt.extend({
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    const server = drop(loaded);
    await typeAtTheEnd(canvas, inOneGo);
    await waitFor(() => expect(text).toHaveAttribute("contenteditable", "false"));
    server.reachable = true;
    useConnection.setState({ open: true });
    await waitFor(() => expect(server.text).toContain("Beans after them."));
    await waitFor(() => expect(text).toHaveAttribute("contenteditable", "true"));
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
});

/** Loom's frame comes back, as after a restored backup, while there still is no room. */
export const NoRoomAsLoomOpens = meta.story({
  ...written,
  beforeEach: [
    othersAreSent,
    ...written.beforeEach,
    () => {
      useUnsent.setState({ trouble: { why: "full", words: () => "Beans after them." } });
      return () => useUnsent.setState({ trouble: null });
    },
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("alert")).toBeVisible();
    await expect(await textOf(canvas)).toBeVisible();
  },
});

/** A Page longer than the phone with its keyboard up shows. */
const longer = docOf(
  ...Array.from({ length: 12 }, (_, index) => line(`Row ${index + 1} is sown once it is warm.`)),
  line("Peas go in first, along the fence."),
  ...Array.from({ length: 6 }, (_, index) => line(`Row ${index + 14} waits.`)),
);
const onALongerPage = ({ loaded }: { loaded: Loaded }) => {
  const servers = loaded.pageServers as SamplePageServers;
  servers.put(page.id, new SamplePageServer(page.title, longer));
};

/** Types where a phone's keyboard leaves the caret, low on the screen, and waits for the note there. */
async function noteWhileTyping(
  canvas: Canvas,
  keyboard: (keys: string) => Promise<void>,
  words: RegExp,
  between: () => Promise<void> = async () => {},
) {
  const main = canvas.getByRole("main");
  await typeAtTheEnd(canvas, keyboard);
  const typed = within(await textOf(canvas)).getByText(/Beans after them/);
  main.scrollTop += typed.getBoundingClientRect().bottom + 64 - main.getBoundingClientRect().bottom;
  const { top } = typed.getBoundingClientRect();
  await between();
  const note = await canvas.findByRole("alert");
  await expect(note).toHaveTextContent(words);
  // The line stays where it was, in sight.
  await expect(Math.abs(typed.getBoundingClientRect().top - top)).toBeLessThan(1);
  const seen = main.getBoundingClientRect();
  await expect(typed.getBoundingClientRect().top).toBeGreaterThanOrEqual(seen.top);
  await expect(typed.getBoundingClientRect().bottom).toBeLessThanOrEqual(seen.bottom);
  // So does the note, wherever the person scrolls.
  const place = note.getBoundingClientRect().top;
  const { scrollTop } = main;
  for (const at of [0, main.scrollHeight, scrollTop]) {
    main.scrollTop = at;
    await expect(note.getBoundingClientRect().top).toBe(place);
  }
  await expect(within(note).getByRole("button", { name: "Copy what wasn't sent" })).toBeVisible();
}

/** On a phone too the note stays in sight, and what the person sees around the caret where it was. */
export const NoRoomToKeepItOnAPhone = meta.story({
  ...noRoom,
  beforeEach: [...noRoom.beforeEach, onALongerPage],
  parameters: { ...written.parameters, viewport: keyboardUp },
  globals: phone,
  play: async ({ canvas, loaded }) => {
    const text = await textOf(canvas);
    drop(loaded);
    await noteWhileTyping(canvas, inOneGo, /no room left to keep what you type/);
    await waitFor(() => expect(text).toHaveAttribute("contenteditable", "false"));
  },
});

const keptHere = () => keptOf(page.id);
/** What the browser may do to what was kept, once it is. */
async function throwAway(): Promise<void> {
  await waitFor(() => expect(keptHere()).not.toEqual([]));
  for (const key of keptHere()) localStorage.removeItem(key);
}

/** The browser threw away what was kept: it is kept again, and the person hears of it. */
export const ThrownAwayByTheBrowser = meta.story({
  ...written,
  beforeEach: [othersAreSent, ...written.beforeEach],
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    await throwAway();
    await expect(await canvas.findByText(/threw away what Loom had kept/)).toBeVisible();
    await expect(
      keptHere()
        .map((key) => localStorage.getItem(key))
        .join(),
    ).toContain("Beans after them.");
    await expect(await textOf(canvas)).toHaveAttribute("contenteditable", "true");
  },
});

/** On a phone, while the person types on: the note stays in sight, and their line where it was. */
export const ThrownAwayByTheBrowserOnAPhone = meta.story({
  ...written,
  beforeEach: [othersAreSent, ...written.beforeEach, onALongerPage],
  parameters: { ...written.parameters, viewport: keyboardUp },
  globals: phone,
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    drop(loaded);
    await noteWhileTyping(canvas, userEvent.keyboard, /threw away what Loom had kept/, async () => {
      await throwAway();
      await userEvent.keyboard(" So.");
    });
    await userEvent.keyboard(" On and on.");
    await expect(await textOf(canvas)).toHaveTextContent("Beans after them. So. On and on.");
  },
});

/** The Page is deleted for good while it is open: first what wasn't sent, to copy, then the way on. */
export const GoneForGoodWhileOpen = meta.story({
  ...written,
  beforeEach: [
    ...written.beforeEach,
    // Its words are never sent.
    () => () => {
      for (const key of keptHere()) localStorage.removeItem(key);
    },
  ],
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    const server = drop(loaded);
    await typeAtTheEnd(canvas, userEvent.keyboard);
    await canvas.findByText(notSent);
    server.isGone = true;
    server.reachable = true;
    useConnection.setState({ open: true });
    const note = await canvas.findByRole("alert");
    await expect(note).toHaveTextContent("This Page was deleted for good");
    const main = within(canvas.getByRole("main"));
    await expect(
      main.getByRole("region", { name: "What you typed here that wasn't sent" }),
    ).toHaveTextContent("Peas go in first, along the fence. Beans after them.");
    const names = main.getAllByRole("button").map((each) => each.textContent);
    await expect(names.slice(0, 3)).toEqual(["Copy", "Remove from this device", "Reload"]);
  },
});

const twoLines = docOf(
  lineWith("Peas go in first, see ", linkTo(page.id), "."),
  line("Squash needs a bed of its own."),
);
const typedWords = {
  title: "Beds for next year",
  text: {
    version: 3,
    before: docOf(line("")),
    steps: [{ stepType: "replace", from: 0, to: 2, slice: { content: twoLines.content } }],
    after: twoLines,
  },
};
const addedPicture = docOf(line(""), picture(2, "beans.jpg"));
/** A picture and an icon, which have no words. */
const noWords = {
  icon: "🌷",
  text: {
    version: 3,
    before: docOf(line("")),
    steps: [
      { stepType: "replace", from: 2, to: 2, slice: { content: addedPicture.content!.slice(1) } },
    ],
    after: addedPicture,
  },
};

/** What an earlier window left of a Page that isn't there any more; Loom went back to a backup then. */
const leftOfAGonePage = (unsent: object, restoredAt: number | null = null) => ({
  beforeEach: [
    seeded((queryClient) => {
      const undo = seedSidebar(queryClient);
      queryClient.setQueryData(pagesQuery.queryKey, [page]);
      queryClient.setQueryData(backupsQuery.queryKey, { ...sampleBackups, restoredAt });
      return undo;
    }),
    () => nothingKept(goneId),
    ({ loaded, ...context }: { loaded: Loaded }) => {
      const entry = `loom.unsent.${goneId}.${crypto.randomUUID()}`;
      const left = {
        format: 1,
        client: "a tab that was closed",
        called: "Beds",
        restoredAt: null,
        ...unsent,
      };
      localStorage.setItem(entry, JSON.stringify(left));
      const servers = loaded.pageServers as SamplePageServers;
      servers.of(goneId).isGone = true;
      sendKept(servers.of, sayNotSent(routerOf(context)));
      return () => localStorage.removeItem(entry);
    },
  ],
});

/** As Loom starts, a line says so wherever the person is, and leads to the words. */
export const NotSentAtTheStart = meta.story({
  ...appAt("/settings"),
  ...leftOfAGonePage(typedWords),
  play: async ({ canvas }) => {
    const body = within(document.body);
    const told = await body.findByText("What you typed in “Beds” wasn't sent");
    await waitFor(() => expect(told).toBeVisible());
    await expect(await canvas.findByRole("heading", { level: 1 })).toBeVisible();
    await expect(body.getByRole("button", { name: "Show it" })).toBeVisible();
  },
});

/** The Page was deleted for good before what was typed got there: its words are here to copy. */
export const GoneForGood = meta.story({
  ...appAt(`/pages/${goneId}`),
  ...leftOfAGonePage(typedWords),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByRole("heading", { level: 1, name: "Beds" })).toBeVisible();
    await expect(canvas.getByText("This Page was deleted for good.")).toBeVisible();
    const words = await canvas.findByText(/Squash needs a bed of its own/);
    await expect(words.textContent).toBe(
      "Beds for next year\nPeas go in first, see What to plant in March.\nSquash needs a bed of its own.",
    );
    await expect(canvas.getByRole("button", { name: "Copy" })).toBeVisible();
    // Taken off the device, with a way back.
    await userEvent.click(canvas.getByRole("button", { name: "Remove from this device" }));
    await waitFor(() => expect(canvas.queryByText(/Squash needs/)).toBeNull());
    await expect(canvas.getByText("This Page is no longer in Loom.")).toBeVisible();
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

/** What was changed there had no words: Loom names it, as there is nothing to copy. */
export const GoneForGoodWithoutWords = meta.story({
  ...appAt(`/pages/${goneId}`),
  ...leftOfAGonePage(noWords),
  play: async ({ canvas }) => {
    const lost = await canvas.findByRole("region", {
      name: "What you changed here that wasn't sent",
    });
    await expect(lost).toHaveTextContent("The icon 🌷 and the picture beans.jpg.");
    await expect(canvas.getByText("This Page was deleted for good.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Copy" })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Remove from this device" })).toBeVisible();
  },
});

/** On a phone, with words to copy and an icon to name. */
export const GoneForGoodWithAnIconOnAPhone = meta.story({
  ...appAt(`/pages/${goneId}`),
  ...leftOfAGonePage({ ...typedWords, icon: "🌷" }),
  globals: phone,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("And the icon 🌷.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Copy" })).toBeVisible();
  },
});

/** The line at the start, for a change without words. */
export const ChangeNotSentAtTheStart = meta.story({
  ...appAt("/settings"),
  ...leftOfAGonePage(noWords),
  play: async () => {
    const body = within(document.body);
    const told = await body.findByText("What you changed in “Beds” wasn't sent");
    await waitFor(() => expect(told).toBeVisible());
  },
});

/** Loom went back to a backup that is older than the Page: it wasn't deleted, and nobody is told so. */
export const NotInTheBackup = meta.story({
  ...appAt(`/pages/${goneId}`),
  ...leftOfAGonePage(typedWords, 1_798_000_000_000),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Squash needs a bed of its own/)).toBeVisible();
    await expect(
      canvas.getByText("Loom has gone back to a backup since, and no longer has this Page."),
    ).toBeVisible();
    await expect(canvas.queryByText(/deleted for good/)).toBeNull();
  },
});
