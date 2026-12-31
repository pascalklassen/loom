import type { Session } from "@loom/contract";
import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { keyboardUp } from "../../.storybook/touch.ts";
import {
  chatsInStates,
  sampleEndlessChat,
  sampleWaitingChat,
  tell,
} from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { ThreadView } from "../chats/thread-view.tsx";
import { loadHighlighter } from "../code/highlighter.ts";
import { monacoReady, peekMonaco } from "../code/monaco.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { seedHistory } from "../pages/history-samples.ts";
import { OpenPage } from "../pages/open-page.tsx";
import {
  checklist,
  docOf,
  heading,
  line,
  pageIds,
  samplePage,
  SamplePageServer,
  type SamplePageServers,
} from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { SidePlace } from "../shell/side-place.tsx";
import { layoutQueryKey } from "../workbench/layout-query.ts";
import { sampleWorkspace, seedSampleWorkspace } from "../workspaces/workspace-samples.ts";

// Ctrl+F in an open Page or chat, over the app's own shortcuts.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

type Canvas = ReturnType<typeof within>;
type Loaded = Record<string, unknown>;
type User = { keyboard: (keys: string) => Promise<void> };

const phone = { viewport: { value: "phone" } };
const page = samplePage(pageIds.plan, "Die Wohnungsübergabe", 50);
const pageText = docOf(
  line("Everything for the day the keys change hands."),
  heading(1, "Before the Übergabe"),
  checklist(["Read the meters", true], ["Take a picture of every room", false]),
  ...Array.from({ length: 30 }, (_, index) => line(`Box ${index + 1} is packed and named.`)),
  heading(1, "On the day"),
  line("The ubergabe is at nine. Bring all keys, and the list from the last Übergabe."),
);

/** The Page and the long chat, in a sidebar with others. */
const withBoth = ({ loaded }: { loaded: Loaded }) => {
  (loaded.pageServers as SamplePageServers).put(
    page.id,
    new SamplePageServer(page.title, pageText),
  );
  return seeded((queryClient) => {
    const undo = seedSidebar(queryClient);
    queryClient.setQueryData(pagesQuery.queryKey, [page]);
    queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions = []) => [
      ...sessions,
      sampleEndlessChat.session,
    ]);
    return undo;
  })({ loaded });
};
const onThePage = { ...appAt(`/pages/${page.id}`), beforeEach: withBoth };
/** The same, with an older Version of the Page. */
const withItsHistory = {
  ...onThePage,
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    const undoBoth = withBoth({ loaded });
    const undoHistory = seeded((queryClient) =>
      seedHistory(queryClient, page, (loaded.pageServers as SamplePageServers).of(page.id), [
        {
          at: new Date(2026, 11, 11, 9, 5),
          content: { title: page.title, doc: docOf(line("The day the keys change hands.")) },
        },
        { at: new Date(2026, 11, 15, 8, 15), content: { title: page.title, doc: pageText } },
      ]),
    )({ loaded });
    return () => {
      undoHistory?.();
      undoBoth?.();
    };
  },
};
const inTheChat = {
  ...appAt(`/projects/loom/chats/${sampleEndlessChat.session.id}`),
  beforeEach: withBoth,
};

/** Presses Ctrl+F, once the Page or chat is there. */
async function find(user: User): Promise<HTMLInputElement> {
  await user.keyboard("{Control>}f{/Control}");
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Find in Page" });
  await expect(field).toHaveFocus();
  return field;
}
const bar = () => within(screen.getByRole("search", { name: "Find in Page" }));
const says = (words: string) =>
  waitFor(() => expect(bar().getByRole("status")).toHaveTextContent(words));

const marks = (name: string) =>
  [...(CSS.highlights.get(name) ?? [])].map((range) => (range as Range).toString());
/** The match the person is at. */
const current = () => [...CSS.highlights.get("find-current")!][0] as Range;

/** It is in sight, clear of the bar and of the edges of what scrolls it. */
async function isInSight(scroller: HTMLElement) {
  await waitFor(() => {
    const match = current().getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    expect(match.height).toBeGreaterThan(0);
    expect(match.top).toBeGreaterThan(bar().getByRole("status").getBoundingClientRect().bottom);
    expect(match.bottom).toBeLessThan(view.bottom);
  });
}

const textOf = (canvas: Canvas): Promise<HTMLElement> =>
  canvas.findByRole("textbox", { name: "Text" });

/** The title counts too, whatever the umlauts and capitals. Esc goes back to the text, at the match. */
export const InAPage = meta.story({
  ...onThePage,
  play: async ({ canvas, userEvent, step }) => {
    const text = await textOf(canvas);
    text.focus();
    await find(userEvent);
    await userEvent.keyboard("übergabe");
    await says("1 of 4");
    await expect(marks("find")).toEqual(["übergabe", "Übergabe", "ubergabe", "Übergabe"]);
    await step("Next, previous, and around the ends", async () => {
      await userEvent.keyboard("{Enter}{Enter}");
      await says("3 of 4");
      await expect(current().toString()).toBe("ubergabe");
      await isInSight(canvas.getByRole("main"));
      await userEvent.click(bar().getByRole("button", { name: "Next match" }));
      await says("4 of 4");
      await userEvent.click(bar().getByRole("button", { name: "Next match" }));
      await says("1 of 4");
      await userEvent.click(bar().getByRole("button", { name: "Previous match" }));
      await says("4 of 4");
      await userEvent.click(bar().getByRole("button", { name: "Previous match" }));
      await says("3 of 4");
    });
    await step("Esc closes it, and the caret is at the match", async () => {
      const main = canvas.getByRole("main");
      const at = main.scrollTop;
      await userEvent.keyboard("{Escape}");
      await expect(screen.queryByRole("search")).toBeNull();
      await expect(marks("find")).toEqual([]);
      await expect(marks("find-current")).toEqual([]);
      await expect(text).toHaveFocus();
      await userEvent.keyboard("!");
      await expect(text).toHaveTextContent("The ubergabe! is at nine");
      await expect(Math.abs(main.scrollTop - at)).toBeLessThan(60);
    });
    // Open again, for the picture.
    await find(userEvent);
    await userEvent.keyboard("übergabe");
    await says("3 of 4");
    await isInSight(canvas.getByRole("main"));
  },
});

/** What is typed in the Page meanwhile counts, here or in another window. */
export const WhileThePageChanges = meta.story({
  ...onThePage,
  play: async ({ canvas, loaded, userEvent }) => {
    await textOf(canvas);
    await find(userEvent);
    await userEvent.keyboard("übergabe");
    await says("1 of 4");
    (loaded.pageServers as SamplePageServers).of(page.id).typeElsewhere(" Übergabe!");
    await says("1 of 5");
  },
});

/** Several words all have to be there, in any order; each is a match. */
export const SeveralWords = meta.story({
  ...onThePage,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await find(userEvent);
    await userEvent.keyboard("packed box 17");
    await says("1 of 3");
    await expect(marks("find")).toEqual(["Box", "17", "packed"]);
    await isInSight(canvas.getByRole("main"));
  },
});

/** Nothing there, and too little typed to look for: one or two letters are for names alone. */
export const NoMatch = meta.story({
  ...onThePage,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await find(userEvent);
    await userEvent.keyboard("wo");
    await says("Type 3 letters");
    await userEvent.keyboard("hnzimmer");
    await says("No matches");
    await expect(bar().getByRole("button", { name: "Next match" })).toBeDisabled();
    await expect(marks("find")).toEqual([]);
  },
});

const transcriptIn = (canvas: Canvas) => canvas.findByRole("log", { name: "Transcript" });

/** A chat of 300 turns, open at its end: the matches are near its start, and not drawn. */
export const FarAboveInAChat = meta.story({
  ...inTheChat,
  play: async ({ canvas, userEvent, step }) => {
    const transcript = await transcriptIn(canvas);
    await waitFor(() => expect(transcript).toHaveTextContent("Pack box 300."));
    await expect(transcript).not.toHaveTextContent("Wohnungsübergabe");
    await find(userEvent);
    // From the end of the chat, the nearest is the last one. What a command printed doesn't count.
    await userEvent.keyboard("ubergabe");
    await says("3 of 3");
    await waitFor(() => expect(marks("find-current")).toEqual(["ÜBERGABE"]));
    await isInSight(transcript);
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    await says("2 of 3");
    await expect(current().toString()).toBe("übergabe");
    await expect(marks("find")).toEqual(["übergabe", "übergabe", "ÜBERGABE"]);
    await step("Every one of many, drawn or not", async () => {
      await userEvent.clear(bar().getByRole("textbox"));
      // In every answer but the one about the handover.
      await userEvent.keyboard("forty");
      await says("3 of 299");
      await userEvent.keyboard("{Shift>}{Enter}{Enter}{Enter}{/Shift}");
      await says("299 of 299");
      await waitFor(() => expect(marks("find-current")).toEqual(["forty"]));
      await isInSight(transcript);
    });
    await userEvent.clear(bar().getByRole("textbox"));
    await userEvent.keyboard("wohnungsübergabe");
    await says("2 of 2");
    await waitFor(() => expect(marks("find-current")).toEqual(["Wohnungsübergabe"]));
    await isInSight(transcript);
  },
});

const streaming = chatsInStates.editing.session;

/** Claude's words count as they come, and what is found stays where it is. */
export const WhileClaudeWrites = meta.story({
  render: () => (
    <main className="h-svh">
      <ThreadView sessionId={streaming.id} checkout={null} />
    </main>
  ),
  play: async ({ canvas, userEvent }) => {
    await transcriptIn(canvas);
    await find(userEvent);
    await userEvent.keyboard("three times");
    await says("1 of 2");
    for (const text of ["It is tried **thr", "ee** times now."]) {
      tell(streaming, { type: "text-delta", blockId: "more", kind: "text", text });
    }
    await says("1 of 4");
    await waitFor(() => expect(marks("find")).toEqual(["three", "times", "three", "times"]));
  },
});

const searchIn = (part: HTMLElement) => within(part).queryByRole("search");

/** With a chat beside a Page, Ctrl+F is about the one the person is in. */
export const AChatBesideAPage = meta.story({
  beforeEach: withBoth,
  render: () => (
    <div className="flex h-svh">
      <main className="min-w-0 flex-1 overflow-auto">
        <OpenPage pageId={page.id} />
      </main>
      <SidePlace of="chat" title={sampleEndlessChat.session.title} close={() => {}}>
        <ThreadView sessionId={sampleEndlessChat.session.id} checkout={null} />
      </SidePlace>
    </div>
  ),
  play: async ({ canvas, userEvent, step }) => {
    const text = await textOf(canvas);
    const chat = canvas.getByRole("complementary", { name: "Chat" });
    const main = canvas.getByRole("main");
    await transcriptIn(canvas);
    await step("Nowhere yet: the Page", async () => {
      await find(userEvent);
      await expect(searchIn(main)).toBeVisible();
      await expect(searchIn(chat)).toBeNull();
      await userEvent.keyboard("{Escape}");
    });
    await step("The focus in the message box: the chat", async () => {
      within(chat).getByRole("textbox", { name: "Message" }).focus();
      await find(userEvent);
      await expect(searchIn(chat)).toBeVisible();
      await expect(searchIn(main)).toBeNull();
      await userEvent.keyboard("{Escape}");
      await expect(searchIn(chat)).toBeNull();
      await expect(within(chat).getByRole("textbox", { name: "Message" })).toHaveFocus();
    });
    await step("The caret in the text: the Page", async () => {
      text.focus();
      await find(userEvent);
      await expect(searchIn(main)).toBeVisible();
      await userEvent.keyboard("{Escape}");
    });
    await step("A press on the chat's words, which take no focus: the chat", async () => {
      await userEvent.click(within(chat).getByText(/^Day 300 has two/));
      await find(userEvent);
      await expect(searchIn(chat)).toBeVisible();
      await userEvent.keyboard("übergabe");
      await says("3 of 3");
      await waitFor(() => expect(marks("find-current")).toEqual(["ÜBERGABE"]));
    });
  },
});

const withTheCode = seeded((queryClient) => {
  const undo = seedSampleWorkspace(queryClient);
  queryClient.setQueryData(layoutQueryKey({ workspaceId: sampleWorkspace.id }), null);
  seedCheckoutFiles(queryClient, { workspaceId: sampleWorkspace.id });
  return undo;
});

/** In Code the editor keeps its own, and the chat beside it has Loom's. */
export const FilesKeepTheirOwn = meta.story({
  ...appAt(
    `/projects/loom/workspaces/${sampleWorkspace.id}/code?tab=file:src/app.ts&chat=${sampleWorkspace.sessionId}`,
  ),
  loaders: [async () => void (await Promise.all([monacoReady(), loadHighlighter()]))],
  beforeEach: withTheCode,
  play: async ({ canvas, canvasElement, userEvent }) => {
    const chat = await canvas.findByRole("complementary", { name: "Chat" });
    const message = await within(chat).findByRole("textbox", { name: "Message" });
    await waitFor(() => expect(message).toHaveFocus());
    const editor = await waitFor(() => {
      const [found] = peekMonaco()!.editor.getEditors();
      expect(found).toBeDefined();
      return found!;
    });
    editor.focus();
    await waitFor(() => expect(editor.hasTextFocus()).toBe(true));
    // Monaco goes by the old key codes, which user-event leaves out.
    const press = { key: "f", code: "KeyF", keyCode: 70, ctrlKey: true, bubbles: true };
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { ...press, cancelable: true }),
    );
    await waitFor(() =>
      expect(canvasElement.querySelector(".monaco-editor .find-widget.visible")).not.toBeNull(),
    );
    await expect(screen.queryByRole("search", { name: "Find in Page" })).toBeNull();
    message.focus();
    await find(userEvent);
    await expect(within(chat).getByRole("search", { name: "Find in Page" })).toBeVisible();
  },
});

const planning = chatsInStates.plan.session;

/** A chat that waits for the person: what Claude asks counts, though its card stands apart from the rest. */
export const InAQuestion = meta.story({
  render: () => (
    <main className="h-svh">
      <ThreadView sessionId={sampleWaitingChat.id} checkout={null} />
    </main>
  ),
  play: async ({ canvas, userEvent }) => {
    const card = await canvas.findByRole("region", { name: "Question" });
    await find(userEvent);
    await userEvent.keyboard("lucide");
    await says("1 of 1");
    await waitFor(() => expect(marks("find-current")).toEqual(["Lucide"]));
    await userEvent.clear(bar().getByRole("textbox"));
    await userEvent.keyboard("which icon set");
    await says("1 of 3");
    await waitFor(() => expect(marks("find")).toEqual(["Which", "icon", "set"]));
    await expect(card).toContainElement(current().startContainer.parentElement);
  },
});

/** A plan is found on its card while it waits, and once answered in the line that shows it. */
export const InAPlan = meta.story({
  globals: phone,
  parameters: { viewport: keyboardUp },
  render: () => (
    <main className="h-svh">
      <ThreadView sessionId={planning.id} checkout={null} />
    </main>
  ),
  play: async ({ canvas, userEvent, step }) => {
    const plan = await canvas.findByRole("region", { name: "Plan" });
    // It scrolls by itself, and starts at its top.
    const cards = plan.closest("section")!.parentElement!;
    await expect(cards.scrollHeight).toBeGreaterThan(cards.clientHeight);
    await find(userEvent);
    await userEvent.keyboard("caller changes");
    await says("1 of 2");
    await waitFor(() => expect(marks("find-current")).toEqual(["caller"]));
    await isInSight(cards);
    await step("Answered, its line opens to show the match", async () => {
      tell(planning, {
        type: "waiting-answered",
        waitingId: "p-w2",
        answer: { kind: "option", optionId: "allow" },
        by: "desktop",
      });
      await waitFor(() => expect(plan).not.toBeInTheDocument());
      await says("1 of 2");
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(marks("find-current")).toEqual(["changes"]));
      await isInSight(await transcriptIn(canvas));
    });
  },
});

const thinking = chatsInStates.manySteps.session;

/** What Claude thought is found too, though it is folded away twice: both open to show the match. */
export const InAThought = meta.story({
  render: () => (
    <main className="h-svh">
      <ThreadView sessionId={thinking.id} checkout={null} />
    </main>
  ),
  play: async ({ canvas, userEvent }) => {
    const transcript = await transcriptIn(canvas);
    await find(userEvent);
    await userEvent.keyboard("retry belongs");
    await says("1 of 2");
    await waitFor(() => expect(marks("find-current")).toEqual(["retry"]));
    await isInSight(transcript);
    // Of the two stretches only the one with the match opened.
    await expect(within(transcript).getByRole("button", { name: /1 failed$/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  },
});

/** Opens it from the "…", as a phone does, with the field ready to type in. */
async function findFromTheMenu(
  canvas: Canvas,
  user: { click: (at: Element) => Promise<void> },
  /** The page's, unless said. */
  more?: HTMLElement,
) {
  await user.click(more ?? (await cornerMore(canvas)));
  await user.click(await screen.findByRole("menuitem", { name: /^Find in Page/ }));
  const field = await screen.findByRole("textbox", { name: "Find in Page" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await expect(field).toHaveFocus();
}

/** On a phone. */
export const OnAPhone = meta.story({
  ...onThePage,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await findFromTheMenu(canvas, userEvent);
    await userEvent.keyboard("übergabe");
    await says("1 of 4");
    await isInSight(canvas.getByRole("main"));
    const main = canvas.getByRole("main");
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** Chooses this in the Page's "…". */
async function chooseInTheMenu(
  canvas: Canvas,
  user: { click: (at: Element) => Promise<void> },
  name: string,
) {
  await user.click(await cornerMore(canvas));
  await user.click(await screen.findByRole("menuitem", { name }));
}
/** What covers the Page is drawn over its bar. What is inert takes no press, so it is lifted to ask. */
async function coversTheBar() {
  const close = bar().getByRole("button", { name: "Close Find" });
  const covered = close.closest<HTMLElement>("[inert]")!;
  const { left, top, width, height } = close.getBoundingClientRect();
  covered.inert = false;
  const drawn = document.elementFromPoint(left + width / 2, top + height / 2);
  covered.inert = true;
  await expect(close.closest("[role=search]")!.contains(drawn)).toBe(false);
}

/** With its history beside it the Page scrolls by itself, and the match comes into sight there. */
export const WithTheHistoryBeside = meta.story({
  ...withItsHistory,
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    await chooseInTheMenu(canvas, userEvent, "History");
    const list = await canvas.findByRole("complementary", { name: "History" });
    await waitFor(() => expect(document.activeElement).toHaveTextContent("as it is now"));
    await findFromTheMenu(canvas, userEvent);
    await userEvent.keyboard("ubergabe{Enter}{Enter}");
    await says("3 of 4");
    const column = text.closest<HTMLElement>("[data-page-column], main")!;
    await isInSight(column);
    await expect(column.scrollTop).toBeGreaterThan(0);
    await expect(list).toBeVisible();
  },
});

/** An old Version lies over the bar as over the rest, and back at now it is as it was. */
export const UnderAnOldVersion = meta.story({
  ...withItsHistory,
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    await chooseInTheMenu(canvas, userEvent, "History");
    const list = await canvas.findByRole("complementary", { name: "History" });
    await findFromTheMenu(canvas, userEvent);
    await userEvent.keyboard("ubergabe{Enter}{Enter}");
    await says("3 of 4");
    const older = within(list).getByRole("button", { name: /09:05/ });
    await userEvent.click(older);
    const version = await canvas.findByRole("region", { name: "An old Version" });
    await within(version).findByRole("button", { name: "Restore this Version" });
    await coversTheBar();
    await userEvent.click(within(version).getByRole("button", { name: "Back to now" }));
    await waitFor(() => expect(version).not.toBeInTheDocument());
    await says("3 of 4");
    await isInSight(text.closest<HTMLElement>("[data-page-column], main")!);
    // Over it again, for the picture.
    await userEvent.click(older);
    await canvas.findByRole("button", { name: "Restore this Version" });
  },
});

/** On a phone the history covers the Page and its bar, and there is nothing to find words in. */
export const UnderTheHistoryOnAPhone = meta.story({
  ...withItsHistory,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await findFromTheMenu(canvas, userEvent);
    await userEvent.keyboard("übergabe");
    await says("1 of 4");
    await chooseInTheMenu(canvas, userEvent, "History");
    await canvas.findByRole("complementary", { name: "History" });
    await coversTheBar();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await userEvent.click(await cornerMore(canvas));
    await expect(await screen.findByRole("menuitem", { name: "Close the history" })).toBeVisible();
    await expect(screen.queryByRole("menuitem", { name: /^Find in Page/ })).toBeNull();
  },
});

/** Where a phone finds it: in the page's "…". */
export const InTheMenuOnAPhone = meta.story({
  ...onThePage,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await cornerMore(canvas));
    await expect(await screen.findByRole("menuitem", { name: /^Find in Page/ })).toBeVisible();
  },
});

/** Opened from the "…", Esc goes back to the text as well, at the match. */
export const BackFromTheMenu = meta.story({
  ...onThePage,
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    text.focus();
    await findFromTheMenu(canvas, userEvent);
    await userEvent.keyboard("ubergabe{Enter}{Enter}");
    await says("3 of 4");
    await userEvent.keyboard("{Escape}");
    await expect(text).toHaveFocus();
    await userEvent.keyboard("!");
    await expect(text).toHaveTextContent("The ubergabe! is at nine");
  },
});

/** On a phone the chat over a file has a "…" of its own, as the top bar's is the file's. */
export const InAChatOverAFile = meta.story({
  ...appAt(
    `/projects/loom/workspaces/${sampleWorkspace.id}/code?tab=file:src/app.ts&chat=${sampleWorkspace.sessionId}`,
  ),
  globals: phone,
  loaders: [async () => void (await Promise.all([monacoReady(), loadHighlighter()]))],
  beforeEach: withTheCode,
  play: async ({ canvas, userEvent }) => {
    const chat = await canvas.findByRole("complementary", { name: "Chat" });
    await transcriptIn(canvas);
    await findFromTheMenu(
      canvas,
      userEvent,
      within(chat).getByRole("button", { name: /^More for/ }),
    );
    await expect(searchIn(chat)).toBeVisible();
    await userEvent.keyboard("nowhere");
    await says("No matches");
  },
});

/** In a chat on a phone: Close is a button there. */
export const InAChatOnAPhone = meta.story({
  ...inTheChat,
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const transcript = await transcriptIn(canvas);
    await findFromTheMenu(canvas, userEvent);
    await userEvent.click(bar().getByRole("button", { name: "Close Find" }));
    await expect(screen.queryByRole("search")).toBeNull();
    await findFromTheMenu(canvas, userEvent);
    await userEvent.keyboard("übergabe");
    await says("3 of 3");
    await waitFor(() => expect(marks("find-current")).toEqual(["ÜBERGABE"]));
    await isInSight(transcript);
  },
});

/** A Workspace's page is its chat, and its "…" has it as well. */
export const InAWorkspacesChat = meta.story({
  ...appAt(`/projects/loom/workspaces/${sampleWorkspace.id}`),
  beforeEach: seeded(seedSampleWorkspace),
  play: async ({ canvas, userEvent }) => {
    await transcriptIn(canvas);
    await findFromTheMenu(canvas, userEvent);
    await userEvent.keyboard("nowhere");
    await says("No matches");
  },
});

export const InGerman = meta.story({
  ...onThePage,
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    await canvas.findByText("The ubergabe is at nine.", { exact: false });
    await userEvent.keyboard("{Control>}f{/Control}");
    const field = within(await screen.findByRole("search", { name: "Auf der Seite suchen" }));
    await userEvent.keyboard("übergabe");
    await waitFor(() => expect(field.getByRole("status")).toHaveTextContent("1 von 4"));
  },
});
