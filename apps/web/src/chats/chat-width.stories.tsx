import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import { writingOn, type Canvas, type Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { loadHighlighter } from "../code/highlighter.ts";
import { chatsInStates, specPage } from "./chat-samples.ts";
import { useChatWidth } from "./chat-width.ts";
import { rememberChat } from "./last-chat.ts";
import { sessionsQuery } from "./sessions-query.ts";

// How a chat uses the width it has, in the app: all the room beside the sidebar or one
// column, with lines that stay readable, and tables whose words stay whole in either.

const { tables, long } = chatsInStates;
const wideWindow = { viewport: { value: "wide" } };
const phone = { viewport: { value: "phone" } };
const column = 43 * 16;
const longestLine = 52 * 16;

const withTheChats = (queryClient: QueryClient) => {
  queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions = []) => [
    ...sessions,
    tables.session,
    long.session,
  ]);
};
/** The story at a chat, as a page of its own. */
const reading = ({ session }: { session: Session }) => ({
  ...appAt(`/projects/loom/chats/${session.id}`),
  beforeEach: seeded((queryClient) => {
    const undo = seedSidebar(queryClient);
    withTheChats(queryClient);
    return undo;
  }),
});

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  loaders: [async () => void (await loadHighlighter())],
});

const body = () => within(document.body);
const transcriptOf = (canvas: Canvas) => canvas.findByRole("log", { name: "Transcript" });
const boxOf = (canvas: Canvas) => canvas.findByRole("form", { name: "Send a message" });
const widthOf = (element: Element) => element.getBoundingClientRect().width;
/** What was tried, a long address, and the beds. */
const tablesOf = async (canvas: Canvas) => {
  const found = await within(await transcriptOf(canvas)).findAllByRole("table");
  await expect(found).toHaveLength(3);
  return found as [HTMLElement, HTMLElement, HTMLElement];
};

/** Each of these stands on one line, wherever a table has it. */
async function expectWhole(table: HTMLElement, ...words: string[]) {
  for (const word of words) {
    const text = within(table).getAllByText(word)[0]!.firstChild!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
    await expect([word, lines.size]).toEqual([word, 1]);
  }
}

/** A chat has all the room beside the sidebar. Its tables take what they need of it. */
export const FullWidth = meta.story({
  ...reading(tables),
  globals: wideWindow,
  play: async ({ canvas }) => {
    const [checks, address, beds] = await tablesOf(canvas);
    const main = canvas.getByRole("main");
    await expect(widthOf(await boxOf(canvas))).toBe(main.clientWidth - 2 * 24);
    await expect(widthOf(checks)).toBeGreaterThan(column);
    for (const table of [checks, address, beds]) {
      await expect(table.parentElement!.scrollWidth).toBe(table.parentElement!.clientWidth);
    }
    await expectWhole(checks, "No.", "10", "change_database");
  },
});

/** Its text keeps lines that can be read, however much room there is. */
export const TextAtFullWidth = meta.story({
  ...reading(long),
  globals: wideWindow,
  play: async ({ canvas }) => {
    const transcript = within(await transcriptOf(canvas));
    const answer = await transcript.findByText(/^The live stream has three parts/);
    await expect(widthOf(answer)).toBe(longestLine);
    const asked = transcript.getByText(/^How does the live stream work/);
    await expect(widthOf(asked)).toBeLessThanOrEqual(longestLine);
  },
});

/** "Full width" in its "…" gives it one column, and again all the room. A table too wide for that scrolls. */
export const OneColumn = meta.story({
  ...reading(tables),
  globals: wideWindow,
  play: async ({ canvas, userEvent }) => {
    const [checks, , beds] = await tablesOf(canvas);
    const box = await boxOf(canvas);
    const pick = async (name: string) => {
      await userEvent.click(await cornerMore(canvas));
      await userEvent.click(await body().findByRole("menuitem", { name }));
      await waitFor(() => expect(body().queryByRole("menu")).toBeNull());
    };
    await pick("Full width Now");
    await waitFor(() => expect(widthOf(box)).toBe(column));
    await pick("Full width");
    await waitFor(() => expect(widthOf(box)).toBeGreaterThan(column));
    await pick("Full width Now");
    await waitFor(() => expect(widthOf(box)).toBe(column));
    await expectWhole(checks, "No.", "10", "change_database");
    await expectWhole(beds, "20", "2026-03-16", "9.5 kg", "Tuesdays");
    await expect(beds.parentElement!.scrollWidth).toBeGreaterThan(beds.parentElement!.clientWidth);
    const transcript = await transcriptOf(canvas);
    await expect(transcript.scrollWidth).toBeLessThanOrEqual(transcript.clientWidth);
  },
});

/** Beside a Page the tables scroll in the chat, and nothing breaks within a word. */
export const BesideAPage = meta.story({
  ...writingOn(specPage),
  beforeEach: ({ loaded }: { loaded: Loaded }) => {
    const undo = writingOn(specPage).beforeEach({ loaded });
    withTheChats(loaded.queryClient as QueryClient);
    rememberChat({ projectId: "loom" }, tables.session.id);
    return undo;
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Ask Claude" }));
    const [checks, , beds] = await tablesOf(canvas);
    await expectWhole(checks, "No.", "10", "change_database");
    await expectWhole(beds, "20", "2026-03-16", "Tuesdays");
    const transcript = await transcriptOf(canvas);
    await expect(transcript.scrollWidth).toBeLessThanOrEqual(transcript.clientWidth);
  },
});

/** A phone has no more room to give, so the menu has no line for it. */
export const OnAPhone = meta.story({
  ...reading(tables),
  globals: phone,
  play: async ({ canvas, userEvent }) => {
    const [checks] = await tablesOf(canvas);
    await expectWhole(checks, "No.", "10", "change_database");
    const transcript = await transcriptOf(canvas);
    await expect(transcript.scrollWidth).toBeLessThanOrEqual(transcript.clientWidth);
    await userEvent.click(await cornerMore(canvas));
    await expect(await body().findByRole("menuitem", { name: "Copy link" })).toBeVisible();
    await expect(body().queryByRole("menuitem", { name: /^Full width/ })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body().queryByRole("menu")).toBeNull());
    await expect(useChatWidth.getState().full).toBe(true);
  },
});
