import type { Page, Session, TrashEntry } from "@loom/contract";
import { expect, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import type { Canvas } from "../../.storybook/page-story.ts";
import { openSteps } from "../../.storybook/open-steps.ts";
import preview from "../../.storybook/preview.tsx";
import { loadHighlighter } from "../code/highlighter.ts";
import { databasePage, tenRows } from "../databases/database-samples.ts";
import { pageIds, samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { sampleWorkspace, seedSampleWorkspace } from "../workspaces/workspace-samples.ts";
import { ChatPage, NewChatPage } from "./chat-page.tsx";
import {
  boats,
  chatsChangingPages,
  chatsChangingRows,
  chatsInStates,
  oldQuay,
  sampleWaitingChat,
} from "./chat-samples.ts";
import { sessionsQuery } from "./sessions-query.ts";

// A chat in German, where a tool's line says what it did after what it did it to: its lines,
// the cards that ask, what a turn changed, and the same on a phone.

const meta = preview.meta({
  component: ChatPage,
  parameters: { layout: "fullscreen" },
  globals: { language: "de-DE" },
  loaders: [async () => void (await loadHighlighter())],
  decorators: [
    (Story) => (
      <main className="h-svh">
        <Story />
      </main>
    ),
  ],
  args: { chatId: "", checkout: { projectId: "loom" } },
  beforeEach: [
    seeded((queryClient) => {
      const undo = seedSampleWorkspace(queryClient);
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions = []) => [
        ...sessions.filter((session) => !session.workspaceId),
        sampleWaitingChat,
        ...Object.values({ ...chatsInStates, ...chatsChangingPages, ...chatsChangingRows }).map(
          (chat) => chat.session,
        ),
      ]);
      queryClient.setQueryData<Page[]>(pagesQuery.queryKey, [
        samplePage(pageIds.plan, "Landing", 5, { icon: "⚓" }),
        samplePage(pageIds.long, "The quay wall", 60),
        samplePage(boats.id, boats.title, 5),
        samplePage(oldQuay.id, oldQuay.title, 70),
        databasePage,
        ...tenRows.map(({ page }) => page),
      ]);
      queryClient.setQueryData<TrashEntry[]>(trashQuery.queryKey, []);
      return undo;
    }),
  ],
});

const phone = { language: "de-DE", viewport: { value: "phone" } };
const summaryName = "Was Claude diesmal geändert hat";

/** Nothing of a page is wider than the phone. */
async function fitsThePhone(canvasElement: HTMLElement) {
  const page = canvasElement.ownerDocument.documentElement;
  await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
}

async function saysOnTheCard(canvas: Canvas, lines: readonly string[]) {
  const card = await canvas.findByRole("region", { name: "Freigabe" });
  for (const line of lines) await expect(within(card).getByText(line)).toBeVisible();
}

/** The verb stands at the end of a line, after the name of the Page. */
export const ReadingPages = meta.story({
  args: { chatId: chatsInStates.readingPages.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const search = await canvas.findByRole("button", { name: /gesucht:/ });
    await expect(search).toHaveAccessibleName("In Seiten gesucht: „boats quay“ 2 gefunden");
    await expect(canvas.getByRole("link", { name: "Landing" }).closest("p")).toHaveTextContent(
      /^Landinggelesen$/,
    );
    await userEvent.click(search);
    await expect(canvas.getByRole("list", { name: "Gefundene Seiten" })).toBeVisible();
  },
});

export const ReadingPagesOnAPhone = meta.story({
  globals: phone,
  args: { chatId: chatsInStates.readingPages.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await openSteps(canvas, userEvent);
    await expect(await canvas.findByRole("button", { name: /gesucht:/ })).toBeVisible();
    await fitsThePhone(canvasElement);
  },
});

/** What the server offers as an answer is said in German too. */
export const APermission = meta.story({
  args: { chatId: chatsInStates.command.session.id },
  play: async ({ canvas }) => {
    await saysOnTheCard(canvas, [
      "Diesen Befehl ausführen?",
      "Diesen Befehl für diese Sitzung erlauben",
      "„Für diese Sitzung“ gilt, bis Loom neu startet.",
    ]);
    await expect(canvas.getByRole("button", { name: /^Wartet auf dich Möchte/ })).toBeVisible();
  },
});

export const APermissionOnAPhone = meta.story({
  globals: phone,
  args: { chatId: chatsInStates.command.session.id },
  play: async ({ canvas, canvasElement }) => {
    await saysOnTheCard(canvas, ["Für diese Sitzung ablehnen"]);
    await fitsThePhone(canvasElement);
  },
});

/** A question of Claude's, in a chat of a Workspace. */
export const AQuestion = meta.story({
  args: {
    chatId: sampleWaitingChat.id,
    checkout: { projectId: "loom", workspaceId: sampleWorkspace.id },
  },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Frage" });
    await expect(card).toHaveTextContent("Eine Frage an dich");
    await expect(within(card).getByRole("button", { name: "Antworten" })).toBeDisabled();
  },
});

/** A turn that failed: a command it ran, what it changed, and why it ended. */
export const AFailedTurn = meta.story({
  args: { chatId: chatsInStates.failed.session.id },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^Claude ist gescheitert:/)).toBeVisible();
    await expect(canvas.getByRole("group", { name: summaryName })).toBeVisible();
  },
});

/** An Undo that left some of it as it was, and says what. */
export const UndoneInPart = meta.story({
  args: { chatId: chatsChangingPages.undoneInPart.session.id },
  play: async ({ canvas }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    const left = within(summary).getByRole("status", { name: "So gelassen" });
    await expect(left).toHaveTextContent(
      "Landing: „Boats land at the west side, three hours before high water.“ und der Titel",
    );
    await expect(within(summary).getByText("Teils rückgängig gemacht")).toBeVisible();
  },
});

export const UndoneInPartOnAPhone = meta.story({
  globals: phone,
  args: { chatId: chatsChangingPages.undoneInPart.session.id },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("group", { name: summaryName })).toBeVisible();
    await fitsThePhone(canvasElement);
  },
});

/** What came of a CSV file, folded open under its line. */
export const ImportingAFile = meta.story({
  args: { chatId: chatsChangingRows.importing.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const imported = "jobs-2027.csv in Jobs in the garden importiert";
    await userEvent.click(await canvas.findByRole("button", { name: imported }));
    await expect(canvas.getByText("214 Zeilen").parentElement).toHaveTextContent(
      "214 Zeilen aus jobs-2027.csv",
    );
    await expect(canvas.getByText("nichts Neues")).toBeVisible();
  },
});

export const AskedToSetUpADatabase = meta.story({
  args: { chatId: chatsChangingRows.askedToSetUp.session.id },
  play: async ({ canvas }) => {
    await saysOnTheCard(canvas, [
      "Diese Datenbank einrichten?",
      "Neue Eigenschaft: State (Status), damit ist jede Zeile eine Aufgabe; In Arbeit: Under way",
      "Size: Small in An hour umbenennen",
      "After: Seiten verlinken, nur aus Jobs in the garden",
    ]);
  },
});

export const AskedToMakeViews = meta.story({
  args: { chatId: chatsChangingRows.askedToMakeViews.session.id },
  play: async ({ canvas }) => {
    await saysOnTheCard(canvas, [
      "Ansicht „This week“ hinzufügen",
      "„This week“ ans Ende setzen",
      "„This week“: sortiert nach Due, dann Hours (umgekehrt)",
      "„This week“: zeigt den Titel, Due, Who",
    ]);
  },
});

export const AskedToImportAFile = meta.story({
  args: { chatId: chatsChangingRows.askedToImport.session.id },
  play: async ({ canvas }) => {
    await saysOnTheCard(canvas, [
      "Cost wird eine neue Eigenschaft: Cost (Zahl, angezeigt als Euro)",
      "Eine Zeile ist schon da, wenn Job und By whom gleich sind",
      "Werte, die nicht passen, bleiben leer",
    ]);
  },
});

/** A chat before its first message, with the longest words for how Claude works. */
export const ANewChat = meta.story({
  render: () => <NewChatPage checkout={{ projectId: "loom" }} />,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("form", { name: "Chat beginnen" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: /^Aufwand:/ })).toBeVisible();
  },
});

export const ANewChatOnAPhone = meta.story({
  globals: phone,
  render: () => <NewChatPage checkout={{ projectId: "loom" }} />,
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("form", { name: "Chat beginnen" })).toBeVisible();
    await fitsThePhone(canvasElement);
  },
});
