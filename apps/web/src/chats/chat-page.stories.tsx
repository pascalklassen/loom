import type { Page, Session, TrashEntry, UndonePage } from "@loom/contract";
import { Toaster } from "@loom/ui/components/sonner";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import { writtenIn } from "../../.storybook/message-box.ts";
import type { Canvas } from "../../.storybook/page-story.ts";
import { openSteps } from "../../.storybook/open-steps.ts";
import preview from "../../.storybook/preview.tsx";
import { sent } from "../attachments/attachment-samples.ts";
import { loadHighlighter } from "../code/highlighter.ts";
import { databasePage, sixtyRows, tenRows } from "../databases/database-samples.ts";
import { pageIds, samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { client, orpc } from "../rpc/client.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { loomPathType, loomSelectionType, loomTabType } from "../workbench/drops.ts";
import {
  olderChat,
  sampleWorkspace,
  seedSampleWorkspace,
  workingChat,
} from "../workspaces/workspace-samples.ts";
import { ChatPage, NewChat, NewChatPage } from "./chat-page.tsx";
import {
  boats,
  chatsChangingPages,
  chatsChangingRows,
  chatsInStates,
  landing,
  oldQuay,
  plantsPage,
  ropes,
  sampleSessions,
  sampleWaitingChat,
  tell,
} from "./chat-samples.ts";
import { newChatComposerKey, useComposerStore } from "./composer-store.ts";
import { sessionsQuery } from "./sessions-query.ts";

const [needsYou, idle] = sampleSessions as [Session, Session];
const inTheWorkspace = { projectId: "loom", workspaceId: sampleWorkspace.id };

function resetComposers() {
  useComposerStore.setState(useComposerStore.getInitialState());
}

const meta = preview.meta({
  component: ChatPage,
  parameters: { layout: "fullscreen" },
  loaders: [async () => void (await loadHighlighter())],
  decorators: [
    (Story) => (
      <main className="h-svh">
        <Story />
      </main>
    ),
  ],
  args: { chatId: idle.id, checkout: { projectId: "loom" } },
  beforeEach: [
    seeded((queryClient) => {
      const undo = seedSampleWorkspace(queryClient);
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions = []) => [
        ...sessions,
        ...Object.values({ ...chatsInStates, ...chatsChangingPages, ...chatsChangingRows }).map(
          (chat) => chat.session,
        ),
      ]);
      return undo;
    }),
    () => {
      resetComposers();
      return resetComposers;
    },
  ],
});

/** A chat of a Project: its title and state, its Transcript, and its composer. */
export const Idle = meta.story({
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: idle.title, level: 1 })).toBeVisible();
    await expect(canvas.getByTestId("chat-state")).toHaveTextContent("Idle");
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toBeVisible();
    await expect(canvas.getByRole("form", { name: "Send a message" })).toBeVisible();
  },
});

/**
 * A Chat waits on the person: its open Waiting point is answered from a card
 * pinned above the composer, outside the scrolling Transcript.
 */
export const WaitingPoint = meta.story({
  args: { chatId: needsYou.id },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: needsYou.title, level: 1 }),
    ).toBeVisible();
    await expect(canvas.getByTestId("chat-state")).toHaveTextContent("Needs you");
    const approval = await canvas.findByRole("region", { name: "Approval" });
    await expect(approval).toBeVisible();
    await expect(canvas.getByRole("log", { name: "Transcript" })).not.toContainElement(approval);
    const composer = canvas.getByRole("form", { name: "Send a message" });
    await expect(approval.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      composer.getBoundingClientRect().top,
    );
    await expect(canvas.getAllByRole("button", { name: "Allow" })[0]).toBeEnabled();
  },
});

/**
 * An older chat of a Workspace reads as it was left. Its composer holds
 * sending while the current chat works in the Worktree, and offers to stop
 * that one.
 */
export const AnotherChatWorking = meta.story({
  args: { chatId: olderChat.id, checkout: inTheWorkspace },
  play: async ({ canvas, userEvent }) => {
    await expect(
      await canvas.findByRole("heading", { name: olderChat.title, level: 1 }),
    ).toBeVisible();
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toHaveTextContent(
      /Three routes render a/,
    );
    const refusal = canvas.getByRole("status", { name: "Another chat is working" });
    await expect(refusal).toHaveTextContent(
      `Another chat is working in this Worktree: ${workingChat.title}`,
    );
    await expect(within(refusal).getByRole("link", { name: workingChat.title })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Stop it" })).toBeEnabled();
    // The message can be written, but waits to be sent.
    await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Now the phone");
    await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled();
  },
});

/** The address names a chat the Project doesn't have. */
export const AnUnknownChat = meta.story({
  args: { chatId: "00000000-0000-4000-8000-000000000000" },
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: "Nothing here", level: 1 }),
    ).toBeVisible();
    await expect(
      canvas.getByText("That chat isn't in this Project. It may have been removed."),
    ).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Go to Home" })).toBeVisible();
  },
});

/** A chat before its first message: the composer that starts it, with the focus. */
export const ANewChat = meta.story({
  render: () => <NewChatPage checkout={{ projectId: "loom" }} />,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("heading", { name: "New chat", level: 1 })).toBeVisible();
    await expect(canvas.getByRole("form", { name: "Start a Chat" })).toBeVisible();
    await waitFor(() => expect(canvas.getByRole("textbox", { name: "Message" })).toHaveFocus());
  },
});

/** A send that hangs until the story lets it fail. */
function hangingSend(queryClient: QueryClient, key: readonly unknown[]) {
  const answer = Promise.withResolvers<never>();
  queryClient.setMutationDefaults(key as QueryKey, { mutationFn: () => answer.promise });
  return () => answer.reject(new Error("The server is gone"));
}

/** Sending fails after a while: what was sent comes back, before what was typed meanwhile. */
export const TypedWhileSendingFails = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    const fail = hangingSend(loaded.queryClient as QueryClient, orpc.session.send.mutationKey());
    const message = await canvas.findByRole("textbox", { name: "Message" });
    await userEvent.type(message, "Look at the harbour{Enter}");
    await userEvent.type(message, "And at the boats");
    fail();
    await waitFor(() => expect(writtenIn(message)).toBe("Look at the harbour\n\nAnd at the boats"));
    await waitFor(() => expect(canvas.getByRole("button", { name: "Send" })).toBeEnabled());
  },
});

/** The same for a chat that couldn't start, which keeps how it was to work. */
export const TypedWhileAChatFailsToStart = meta.story({
  render: () => <NewChatPage checkout={{ projectId: "loom" }} />,
  beforeEach: () =>
    useComposerStore.getState().setWay(newChatComposerKey("loom"), { model: "opus" }),
  play: async ({ canvas, loaded, userEvent }) => {
    const fail = hangingSend(loaded.queryClient as QueryClient, orpc.session.create.mutationKey());
    const message = await canvas.findByRole("textbox", { name: "Message" });
    await userEvent.type(message, "Look at the harbour{Enter}");
    await waitFor(() => expect(writtenIn(message)).toBe(""));
    await userEvent.type(message, "And at the boats");
    fail();
    await waitFor(() => expect(writtenIn(message)).toBe("Look at the harbour\n\nAnd at the boats"));
    await expect(canvas.getByRole("button", { name: "Model: Opus" })).toBeVisible();
    await waitFor(() => expect(canvas.getByRole("button", { name: "Send" })).toBeEnabled());
  },
});

/** The model, the reasoning and the permissions a new chat starts with are picked in its message box, by keyboard too. */
export const PickingHowAChatWorks = meta.story({
  render: () => <NewChatPage checkout={{ projectId: "loom" }} />,
  play: async ({ canvas, userEvent }) => {
    const form = await canvas.findByRole("form", { name: "Start a Chat" });
    const first = within(form).getByRole("button", { name: "Model: Default model" });
    await expect(within(first).getByText("Default model")).toBeVisible();
    first.focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Opus" }));
    const model = await within(form).findByRole("button", { name: "Model: Opus" });
    await waitFor(() => expect(model).toHaveFocus());
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Extra high" }));
    const reasoning = await within(form).findByRole("button", {
      name: "Reasoning: Extra high reasoning",
    });
    await waitFor(() => expect(reasoning).toHaveFocus());
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Accept edits" }));
    await expect(
      await within(form).findByRole("button", { name: "Permissions: Accept edits" }),
    ).toBeVisible();
    // What the chat then starts with.
    await expect(useComposerStore.getState().ways[newChatComposerKey("loom")]).toEqual({
      model: "opus",
      reasoning: "xhigh",
      permissionMode: "accept-edits",
    });
  },
});

const setsReasoning = fn(async (_input: unknown): Promise<Session> => {
  const session: Session = { ...idle, reasoning: "high" };
  // The chat hears of it before the answer comes.
  tell(idle, { session });
  return session;
});

/** In a chat that is there the reasoning can be picked again, for the messages from then on. */
export const PickingTheReasoningOfAChat = meta.story({
  beforeEach: seeded((queryClient) => {
    setsReasoning.mockClear();
    queryClient.setMutationDefaults(orpc.session.setReasoning.mutationKey(), {
      mutationFn: (input) => setsReasoning(input),
    });
  }),
  play: async ({ canvas, userEvent }) => {
    const form = await canvas.findByRole("form", { name: "Send a message" });
    const reasoning = await within(form).findByRole("button", {
      name: "Reasoning: Default reasoning",
    });
    await userEvent.click(reasoning);
    await userEvent.click(await screen.findByRole("menuitem", { name: "High" }));
    await waitFor(() => expect(reasoning).toHaveAccessibleName("Reasoning: High reasoning"));
    await expect(setsReasoning).toHaveBeenCalledExactlyOnceWith({
      sessionId: idle.id,
      reasoning: "high",
    });
    // Another window picks another: this one follows.
    tell(idle, { session: { ...idle, reasoning: "low" } });
    await waitFor(() => expect(reasoning).toHaveAccessibleName("Reasoning: Low reasoning"));
  },
});

/** The levels there are, and the one in use. */
export const TheReasoningThereIs = meta.story({
  // Radix hides the page behind an open menu from screen readers and keeps the focus in the menu.
  parameters: { a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "Reasoning: Default reasoning" }),
    );
    const levels = await screen.findAllByRole("menuitem");
    await expect(levels.map((level) => level.textContent)).toEqual([
      "Default reasoning",
      "Low",
      "Medium",
      "High",
      "Extra high",
      "Max",
    ]);
  },
});

/** It couldn't be changed: a toast says so, and the message box shows what still holds. */
export const TheReasoningCouldntChange = meta.story({
  decorators: [
    (Story) => (
      <>
        <Story />
        <Toaster />
      </>
    ),
  ],
  beforeEach: seeded((queryClient) =>
    queryClient.setMutationDefaults(orpc.session.setReasoning.mutationKey(), {
      mutationFn: () => Promise.reject(new Error("The server is gone")),
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "Reasoning: Default reasoning" }),
    );
    await userEvent.click(await screen.findByRole("menuitem", { name: "Max" }));
    const said = await screen.findByText(/^Couldn't change the reasoning/);
    await waitFor(() => expect(said).toBeVisible());
    await expect(
      await canvas.findByRole("button", { name: "Reasoning: Default reasoning" }),
    ).toBeVisible();
  },
});

/** Another in a Workspace, while its current one works: it can't start yet. */
export const ANewChatInAWorkspace = meta.story({
  render: () => <NewChatPage checkout={inTheWorkspace} />,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("form", { name: "Start a chat" })).toBeVisible();
    await expect(canvas.getByRole("status", { name: "Another chat is working" })).toBeVisible();
  },
});

const startedId = "5e000000-0000-4000-8000-0000000000fd";

/** The live list may be ahead of the answer that made the chat: it says what the chat does. */
export const AWorkspacesChatThatEndedAtOnce = meta.story({
  // It stays here once the chat has started, where what it does would show.
  render: () => <NewChat checkout={inTheWorkspace} title="New chat" onStarted={() => {}} />,
  beforeEach: seeded((queryClient) => {
    const started = { ...workingChat, id: startedId };
    const others = sampleSessions.filter((session) => !session.workspaceId);
    queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, others);
    queryClient.setMutationDefaults(orpc.workspace.startSession.mutationKey(), {
      mutationFn: async () => {
        const ended: Session = { ...started, state: "idle" };
        queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, [...others, ended]);
        return started;
      },
    });
  }),
  play: async ({ canvas, loaded, userEvent }) => {
    await canvas.findByRole("form", { name: "Start a chat" });
    const message = canvas.getByRole("textbox", { name: "Message" });
    await userEvent.type(message, "Say hello{Enter}");
    await waitFor(() => expect(message).toHaveTextContent(/^$/));
    const queryClient = loaded.queryClient as QueryClient;
    await expect(queryClient.getQueryData(sessionsQuery.queryKey)).toContainEqual(
      expect.objectContaining({ id: startedId, state: "idle" }),
    );
    await expect(canvas.queryByRole("status", { name: "Another chat is working" })).toBeNull();
  },
});

/** The chips on the composer, by their labels. */
function chipsOn(form: HTMLElement): (string | null)[] {
  return within(form)
    .queryAllByRole("listitem")
    .map((chip) => chip.textContent);
}

/**
 * Context chips on the composer, one of each kind: files, lines, a staged
 * change, an image, and a file and a folder from the computer. Each can be removed before
 * sending; "Add to agent context" in Code adds them (context-drops.stories.tsx).
 */
export const ContextChips = meta.story({
  beforeEach: () =>
    useComposerStore.setState({
      chips: {
        [idle.id]: [
          { kind: "file", path: "apps/web/src/chats/composer.tsx" },
          { kind: "lines", path: "apps/web/src/chats/thread-view.tsx", start: 12, end: 30 },
          { kind: "diff", path: "README.md", side: "staged" },
          { kind: "image", path: "docs/screenshots/phone.png" },
          { kind: "attachment", ...sent(60, "spec.pdf") },
          { kind: "outside", name: "scans", path: "C:\\Users\\me\\Desktop\\scans" },
        ],
      },
    }),
  play: async ({ canvas, userEvent }) => {
    const form = await canvas.findByRole("form", { name: "Send a message" });
    await expect(chipsOn(form)).toEqual([
      "composer.tsx",
      "thread-view.tsx:12–30",
      "README.md · staged changes",
      "phone.png",
      "spec.pdf",
      "scans",
    ]);
    await userEvent.click(
      canvas.getByRole("button", { name: "Remove README.md · staged changes" }),
    );
    await expect(chipsOn(form)).not.toContain("README.md · staged changes");
    // Files from the computer can be picked as well as dropped.
    await expect(canvas.getByRole("button", { name: "Attach files" })).toBeVisible();
  },
});

/** Drops data on an element as a browser does, over it first. */
function drop(target: Element, data: Record<string, string>) {
  const dataTransfer = new DataTransfer();
  for (const [type, value] of Object.entries(data)) dataTransfer.setData(type, value);
  for (const type of ["dragenter", "dragover", "drop"]) {
    target.dispatchEvent(
      new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer }),
    );
  }
}

/**
 * What Loom's own drags carry becomes chips on the composer: a tab, a tree
 * file, an image, lines of an editor. Dropped twice, a file is one chip.
 */
export const DroppingContext = meta.story({
  play: async ({ canvas, userEvent }) => {
    const form = await canvas.findByRole("form", { name: "Send a message" });
    const message = within(form).getByRole("textbox", { name: "Message" });
    drop(message, { [loomTabType]: "file:README.md" });
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md"]));
    drop(message, { [loomPathType]: "logo.png" });
    drop(message, {
      [loomSelectionType]: JSON.stringify({ path: "src/app.ts", start: 1, end: 3 }),
    });
    drop(message, { [loomPathType]: "README.md" });
    await waitFor(() => expect(chipsOn(form)).toEqual(["README.md", "logo.png", "app.ts:1–3"]));
    // They go into the message as mentions, so Send is ready without words.
    await expect(within(form).getByRole("button", { name: "Send" })).toBeEnabled();
    for (const name of ["README.md", "logo.png", "app.ts:1–3"]) {
      await userEvent.click(within(form).getByRole("button", { name: `Remove ${name}` }));
    }
    await expect(within(form).getByRole("button", { name: "Send" })).toBeDisabled();
  },
});

/** Bare text dropped on the composer does nothing: no chip, no pasted words. */
export const StrayTextDropDoesNothing = meta.story({
  play: async ({ canvas }) => {
    const form = await canvas.findByRole("form", { name: "Send a message" });
    const message = within(form).getByRole("textbox", { name: "Message" });
    drop(message, { "text/plain": "src/app.ts" });
    await expect(chipsOn(form)).toEqual([]);
    await expect(message).toHaveTextContent(/^$/);
    await expect(form).not.toHaveAttribute("data-dropping");
  },
});

/** On a phone. */
export const OnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toBeVisible();
  },
});

/** A chat in one of its states, on its Project's page. */
const states = chatsInStates;

/** The group a turn's end leaves in place of its edits. */
const summaryName = "Changed in this turn";

/** A part of a changed line in an open diff, inside @pierre/diffs' shadow root. */
function changedPart(diff: HTMLElement, kind: "addition" | "deletion", part = "data-line") {
  const line = diff
    .querySelector("diffs-container")
    ?.shadowRoot?.querySelector<HTMLElement>(`[${part}][data-line-type=change-${kind}]`);
  if (!line) throw new Error("The diff isn't drawn yet");
  return line;
}

/**
 * Claude works: one quiet line for each edit, and Stop where Send stands. When
 * the turn ends, a summary of the files takes the lines' place.
 */
export const EditingFiles = meta.story({
  args: { chatId: states.editing.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    const edited = await within(transcript).findByRole("button", { name: /Edited fetch\.ts/ });
    await expect(edited).toHaveAccessibleName("Edited fetch.ts +5 −1");
    const editing = within(transcript).getByRole("button", { name: /Editing fetch\.test\.ts/ });
    await expect(editing).toHaveAccessibleName("Editing fetch.test.ts +5 −0");
    await expect(canvas.queryByRole("group", { name: summaryName })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Stop" })).toBeEnabled();
    await expect(canvas.queryByRole("button", { name: "Send" })).toBeNull();
  },
});

/** The same turn, ended while the person looks on. */
export const TheTurnEnds = meta.story({
  args: { chatId: states.editing.session.id },
  play: async ({ canvas }) => {
    const { session } = states.editing;
    await canvas.findByRole("button", { name: /Editing fetch\.test\.ts/ });
    tell(
      session,
      { type: "tool-result", toolCallId: "s-e2", isError: false, output: "Updated." },
      { type: "text", blockId: "s9", kind: "text", text: "Both files are changed." },
      { type: "turn-ended", verdict: "success" },
      { session: { ...session, state: "idle", lastTurn: { verdict: "success", at: 1 } } },
    );
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(within(summary).getAllByRole("listitem")).toHaveLength(2);
    await expect(canvas.queryByRole("button", { name: /Edit(ed|ing) fetch/ })).toBeNull();
    await expect(await canvas.findByRole("button", { name: "Send" })).toBeDisabled();
    await expect(canvas.queryByRole("button", { name: "Stop" })).toBeNull();
  },
});

/** What a turn changed, small: two files with their counts. */
export const ChangedTwoFiles = meta.story({
  args: { chatId: states.twoFiles.session.id },
  play: async ({ canvas }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(summary).toHaveTextContent("2 changed files+10−1");
    await expect(within(summary).getAllByRole("listitem")).toHaveLength(2);
    await expect(within(summary).queryByRole("button", { name: /^Show/ })).toBeNull();
    // A command stays, with its output behind it.
    await expect(canvas.getByRole("button", { name: /^Ran pnpm exec vitest/ })).toBeVisible();
  },
});

/** Seven files: three show, and the rest on demand. The keyboard goes on at the first it brought. */
export const ChangedSevenFiles = meta.story({
  args: { chatId: states.sevenFiles.session.id },
  play: async ({ canvas, userEvent, step }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(within(summary).getAllByRole("listitem")).toHaveLength(3);
    const more = within(summary).getByRole("button", { name: "Show 4 more" });
    await step("Show the rest", async () => {
      more.focus();
      await userEvent.keyboard("{Enter}");
      const files = within(summary).getAllByRole("listitem");
      await expect(files).toHaveLength(7);
      await expect(within(files[3]!).getByRole("button")).toHaveFocus();
    });
  },
});

/** The same seven files as the turn leaves them: three, and "Show 4 more". */
export const ManyChangedFiles = meta.story({
  args: { chatId: states.sevenFiles.session.id },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Show 4 more" })).toBeVisible();
  },
});

/**
 * A changed file folds open under its own line: numbered lines in the code's
 * colours, a changed one with an edge of 3 px and a soft fill, the ones Monaco
 * draws in Code.
 */
export const ADiffFoldedOpen = meta.story({
  args: { chatId: states.twoFiles.session.id },
  play: async ({ canvas, userEvent, step }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    const file = within(summary).getByRole("button", { name: /^fetch\.ts/ });
    await expect(file).toHaveAttribute("aria-expanded", "false");
    file.focus();
    await userEvent.keyboard("{Enter}");
    await expect(file).toHaveAttribute("aria-expanded", "true");
    const diff = await within(summary).findByRole("region", { name: /^Changes in .*fetch\.ts$/ });
    await step("Draws a changed line as issue 15 does", async () => {
      const dark = document.documentElement.classList.contains("dark");
      const fill = (kind: "addition" | "deletion") =>
        getComputedStyle(changedPart(diff, kind)).backgroundColor;
      // The code's colours come a moment after its words, on lines drawn anew.
      await waitFor(() => {
        expect(fill("addition")).toBe(dark ? "rgb(29, 41, 32)" : "rgb(237, 246, 239)");
        expect(fill("deletion")).toBe(dark ? "rgb(46, 33, 32)" : "rgb(252, 240, 238)");
      });
      const edge = getComputedStyle(
        changedPart(diff, "addition", "data-column-number"),
        "::before",
      );
      await expect(edge.width).toBe("3px");
      await expect(edge.backgroundColor).not.toBe(fill("addition"));
    });
    await step("Numbers the lines as the file does", async () => {
      await expect(changedPart(diff, "deletion", "data-column-number")).toHaveTextContent("41");
      await expect(changedPart(diff, "addition", "data-column-number")).toHaveTextContent("41");
    });
    await expect(within(summary).getByRole("button", { name: "Open file" })).toBeVisible();
  },
});

/** Pressed again, the file folds closed, and its line keeps the focus. */
export const ADiffFoldedClosed = meta.story({
  args: { chatId: states.twoFiles.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    const file = within(summary).getByRole("button", { name: /^fetch\.ts/ });
    await userEvent.click(file);
    await within(summary).findByRole("region", { name: /^Changes in/ });
    await userEvent.click(file);
    await expect(within(summary).queryByRole("region", { name: /^Changes in/ })).toBeNull();
    await expect(file).toHaveFocus();
  },
});

/** A command's line folds open to the whole command and what it printed. */
export const ACommandFoldedOpen = meta.story({
  args: { chatId: states.failed.session.id },
  play: async ({ canvas, userEvent }) => {
    const line = await canvas.findByRole("button", { name: /^Failed: pnpm exec vitest/ });
    await userEvent.click(line);
    await expect(canvas.getByRole("region", { name: "Command" })).toHaveTextContent(
      "pnpm exec vitest run flaky",
    );
    await expect(canvas.getByRole("region", { name: "Error" })).toHaveTextContent(
      "Error: expected 3, got 2",
    );
  },
});

/** The server takes an answer, as every client of the chat then hears. */
const takesAnswers = (session: Session) =>
  seeded((queryClient) =>
    queryClient.setMutationDefaults(orpc.session.answer.mutationKey(), {
      mutationFn: async (input: Parameters<typeof client.session.answer>[0]) => {
        tell(
          session,
          {
            type: "waiting-answered",
            waitingId: input.waitingId,
            answer: input.answer,
            by: input.client,
          },
          { session: { ...session, state: "working" } },
        );
      },
    }),
  );

/**
 * A question, answered with the keyboard alone from the amber card above the
 * message box. The card goes once it is answered, and the focus passes on to the
 * message box.
 */
export const AQuestion = meta.story({
  args: { chatId: sampleWaitingChat.id, checkout: inTheWorkspace },
  beforeEach: [
    seeded((queryClient) =>
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions = []) => [
        sampleWaitingChat,
        ...sessions.filter((session) => !session.workspaceId),
      ]),
    ),
  ],
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Question" });
    await expect(card).toHaveTextContent("Which icon set should the switcher use?");
    await expect(within(card).getByRole("button", { name: "Answer" })).toBeDisabled();
  },
});

export const AnsweringAQuestion = AQuestion.extend({
  beforeEach: [takesAnswers(sampleWaitingChat)],
  play: async ({ canvas, userEvent }) => {
    const card = await canvas.findByRole("region", { name: "Question" });
    within(card).getByRole("button", { name: "Lucide outlines" }).focus();
    await userEvent.keyboard(" ");
    within(card).getByRole("button", { name: "Answer" }).focus();
    await userEvent.keyboard("{Enter}");
    const transcript = canvas.getByRole("log", { name: "Transcript" });
    await within(transcript).findByText(/Lucide outlines\. Answered in a browser\./);
    const composer = canvas.getByRole("form", { name: "Send a message" });
    await waitFor(() =>
      expect(within(composer).getByRole("textbox", { name: "Message" })).toHaveFocus(),
    );
  },
});

/**
 * Claude asks to run a command no rule covers: the card shows it whole, and
 * what "for this Session" would allow is this command alone.
 */
export const APermission = meta.story({
  args: { chatId: states.command.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent("Run this command?");
    // Nothing runs before it may.
    await expect(
      canvas.getByRole("button", { name: /^Waits for you Wants to run echo/ }),
    ).toBeVisible();
    await expect(within(card).getByRole("region", { name: "Command" })).toHaveTextContent(
      "echo $(date) > build-time.txt",
    );
    await expect(
      within(card).getByRole("button", { name: "Allow this command for this Session" }),
    ).toBeEnabled();
  },
});

/** A plan to go ahead with, whole, as Claude wrote it. */
export const APlan = meta.story({
  args: { chatId: states.plan.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent("Go ahead with this plan?");
    await expect(within(card).getByRole("group", { name: "Plan" })).toHaveTextContent(
      "Only a server's error (500 and up) is tried again",
    );
  },
});

/** Answered on another client first: the card goes, and the Transcript says which answer and where. */
export const AnsweredElsewhere = meta.story({
  args: { chatId: states.command.session.id },
  play: async ({ canvas }) => {
    const { session } = states.command;
    await canvas.findByRole("region", { name: "Approval" });
    tell(session, {
      type: "waiting-answered",
      waitingId: "p-w1",
      answer: { kind: "option", optionId: "allow" },
      by: "desktop",
    });
    const transcript = canvas.getByRole("log", { name: "Transcript" });
    await within(transcript).findByText("Allow. Answered on the desktop.");
    await expect(canvas.queryByRole("button", { name: "Allow" })).toBeNull();
  },
});

/** A turn that failed says why, and how to go on; the edits it made stay in view. */
export const AFailedTurn = meta.story({
  args: { chatId: states.failed.session.id },
  play: async ({ canvas }) => {
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    await within(transcript).findByText("The turn failed: Claude Code ended the turn early.");
    await expect(transcript).toHaveTextContent("Send a message to go on from here.");
    await expect(within(transcript).getByRole("group", { name: summaryName })).toBeVisible();
    await expect(canvas.getByTestId("chat-state")).toHaveTextContent("Failed");
  },
});

/** A turn cut off by a restart: what it was doing shows as cut off, and Resume goes on. */
export const AnInterruptedTurn = meta.story({
  args: { chatId: states.interrupted.session.id },
  play: async ({ canvas }) => {
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    await within(transcript).findByText("Cut off when Loom stopped.");
    await expect(
      within(transcript).getByRole("button", {
        name: "Cut off Was running node migrate.mjs --copy",
      }),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Resume" })).toBeEnabled();
  },
});

/** A long message and a long answer: lines of up to 52rem, 15 px at 1.6. */
export const ALongMessage = meta.story({
  args: { chatId: states.long.session.id },
  play: async ({ canvas }) => {
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    const words = await within(transcript).findByText(/^The live stream has three parts/);
    const { fontSize, lineHeight } = getComputedStyle(words);
    await expect([fontSize, lineHeight]).toEqual(["15px", "24px"]);
    await expect(words.getBoundingClientRect().width).toBeLessThanOrEqual(52 * 16);
    await expect(transcript.scrollWidth).toBeLessThanOrEqual(transcript.clientWidth);
  },
});

const ropesPage = samplePage(ropes.id, ropes.title, 90);
const boatsPage = samplePage(boats.id, boats.title, 5);
const inTheTrash = (page: Page, by: TrashEntry["by"]): TrashEntry => ({
  kind: "page",
  id: page.id,
  at: 0,
  by,
  pages: [page],
});

/** The Pages the chats below name, as the person has them. */
function seedPages(queryClient: QueryClient, ropesAreBack = false) {
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, [
    samplePage(pageIds.plan, "Landing", 5, { icon: "⚓" }),
    samplePage(pageIds.long, "The quay wall", 60),
    boatsPage,
    samplePage(oldQuay.id, oldQuay.title, 70),
    ...(ropesAreBack ? [ropesPage] : []),
  ]);
  queryClient.setQueryData<TrashEntry[]>(
    trashQuery.queryKey,
    ropesAreBack ? [] : [inTheTrash(ropesPage, { kind: "session", sessionId: idle.id })],
  );
}
const withPages = { beforeEach: [seeded((queryClient) => seedPages(queryClient))] };

/** Claude looks something up in the Pages: a quiet line for each use, which names the Page. */
export const ReadingPages = meta.story({
  ...withPages,
  args: { chatId: states.readingPages.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const transcript = within(await canvas.findByRole("log", { name: "Transcript" }));
    const search = await transcript.findByRole("button", { name: /^Searched Pages for/ });
    await expect(search).toHaveAccessibleName("Searched Pages for “boats quay” 2 found");
    await expect(transcript.getByRole("link", { name: "Landing" })).toHaveAttribute(
      "href",
      `/pages/${pageIds.plan}`,
    );
    await expect(transcript.getByRole("link", { name: "Landing" }).closest("p")).toHaveTextContent(
      /^ReadLanding$/,
    );
    await expect(
      transcript.getByRole("link", { name: "The quay wall" }).closest("p"),
    ).toHaveTextContent(/^ReadingThe quay wallpart 2$/);
    // What was found folds open, and what the agent was told of it stays its own.
    await userEvent.click(search);
    const found = within(transcript.getByRole("list", { name: "Found Pages" }));
    await expect(found.getByRole("link", { name: /The quay wall$/ })).toHaveAttribute(
      "href",
      `/pages/${pageIds.long}`,
    );
    await expect(canvas.queryByText("For Claude alone.")).toBeNull();
  },
});

/** So are a file, a chat and a Workspace: each has its sign, and leads there. */
export const AnAnswerThatLinksWork = meta.story({
  args: { chatId: states.linkedWork.session.id },
  play: async ({ canvas }) => {
    const answer = within((await canvas.findByText(/has why\.$/)).closest("p")!);
    const leads = (name: string, to: string) =>
      expect(answer.getByRole("link", { name })).toHaveAttribute("href", to);
    await leads(
      "count-lines.ts",
      "/projects/loom/code?tab=file%3Asrc%2Fcount-lines.ts&lines=L4-L8",
    );
    const workspace = `/projects/loom/workspaces/${sampleWorkspace.id}`;
    await leads("The chat", `${workspace}/chats/${olderChat.id}`);
    await leads("the Workspace", workspace);
  },
});

const looked = async (canvas: Canvas) => {
  const transcript = within(await canvas.findByRole("log", { name: "Transcript" }));
  const links = await transcript.findAllByRole("link", { name: "The quay wall" });
  return links.map((link) => link.closest("p")!.textContent);
};

/** Claude looked at a picture and read a PDF in a Page: each line names both. */
export const LookingAtAPictureAndAPdf = meta.story({
  ...withPages,
  args: { chatId: states.lookingAtFiles.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    await expect(await looked(canvas)).toEqual([
      "ReadThe quay wall",
      "Looked atgauge at low water.jpginThe quay wall",
      "ReadSurvey 2026.pdfinThe quay wallpart 3",
    ]);
  },
});

/** A picture that isn't in Loom yet: the line says it failed, and why behind it. */
export const APictureClaudeCouldNotSee = meta.story({
  ...withPages,
  args: { chatId: states.pictureNotSeen.session.id },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "Couldn't look at IMG_4711.jpg in Landing" }),
    );
    await expect(canvas.getByRole("region", { name: "Error" })).toHaveTextContent(
      /^This file hasn't arrived in Loom yet/,
    );
  },
});

/** A Page Claude names in its answer is a link to it, with the Page's icon. */
export const AnAnswerThatLinksPages = meta.story({
  ...withPages,
  args: { chatId: states.linkedPages.session.id },
  play: async ({ canvas }) => {
    const answer = within((await canvas.findByText(/^At high water, says/)).closest("p")!);
    await expect(answer.getByRole("link", { name: /Landing$/ })).toHaveAttribute(
      "href",
      `/pages/${pageIds.plan}`,
    );
    await expect(answer.getByRole("link", { name: /Landing$/ })).toHaveTextContent("⚓Landing");
    // It opens in Loom; what is on the web opens beside it. The desktop app drops a link
    // that would take Loom's own window there.
    await expect(answer.getByRole("link", { name: /Landing$/ })).not.toHaveAttribute("target");
    const tides = answer.getByRole("link", { name: "tide tables" });
    await expect(tides).toHaveAttribute("href", "https://example.com/tides");
    await expect(tides).toHaveAttribute("target", "_blank");
  },
});

/** A search of the Pages that found nothing says so in its line; there is nothing to fold open. */
export const ASearchThatFoundNothing = meta.story({
  ...withPages,
  args: { chatId: states.foundNothing.session.id },
  play: async ({ canvas }) => {
    const words = await canvas.findByText("“rope price”");
    await expect(words.closest("p")).toHaveTextContent(
      /^Searched Pages for“rope price”nothing found$/,
    );
    await expect(canvas.queryByRole("button", { name: /Searched Pages/ })).toBeNull();
  },
});

/** Claude gets the first twenty of many: the line says how many there are, and the list that it isn't all. */
export const ASearchThatFoundMany = meta.story({
  ...withPages,
  args: { chatId: states.foundMany.session.id },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: /Searched Pages for “boats” 34 found$/ }),
    );
    const found = within(canvas.getByRole("list", { name: "Found Pages" }));
    await expect(found.getAllByRole("listitem")).toHaveLength(20);
    await expect(canvas.getByText("Claude was given these 20 of the 34.")).toBeVisible();
  },
});

/** Without words Claude looks through all its Pages, or through those inside one. */
export const LookingThroughThePages = meta.story({
  ...withPages,
  args: { chatId: states.listedPages.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    await userEvent.click(
      await canvas.findByRole("button", { name: "Looked through the Pages 3 found" }),
    );
    const found = within(canvas.getByRole("list", { name: "Found Pages" }));
    await expect(found.getAllByRole("link")).toHaveLength(3);
    await expect(
      canvas.getByRole("button", { name: "Looked through the Pages in Landing 1 found" }),
    ).toBeVisible();
  },
});

/** A Page Claude may not see, or that isn't there: the line says it failed, and why behind it. */
export const APageClaudeCouldNotRead = meta.story({
  ...withPages,
  args: { chatId: states.pageNotRead.session.id },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Couldn't read a Page" }));
    await expect(canvas.getByRole("region", { name: "Error" })).toHaveTextContent(
      "There is no such Page in this Project.",
    );
  },
});

/** The person's own rule has Claude ask first: the card names the Page. */
export const AskedToReadAPage = meta.story({
  ...withPages,
  args: { chatId: states.askedToRead.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Read this Page\?Landing/);
    await expect(within(card).getByRole("button", { name: "Allow" })).toBeEnabled();
  },
});

/** The same for a picture in a Page. */
export const AskedToLookAtAPicture = meta.story({
  ...withPages,
  args: { chatId: states.askedToLook.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(
      /^Look at this picture\?gauge at low water\.jpginThe quay wall/,
    );
    await expect(within(card).getByRole("button", { name: "Allow" })).toBeEnabled();
  },
});

/** The same for a PDF or another file. */
export const AskedToReadAFile = meta.story({
  ...withPages,
  args: { chatId: states.askedToReadAFile.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Read this file\?Survey 2026\.pdfinThe quay wall/);
    await expect(within(card).getByRole("button", { name: "Allow" })).toBeEnabled();
  },
});

const wrote = chatsChangingPages;

/**
 * Claude changes Pages: a quiet line for each call, which folds open to what it
 * did. Of several Pages it says how many, with a row for each behind it.
 */
export const ChangingPages = meta.story({
  ...withPages,
  args: { chatId: wrote.changing.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const transcript = within(await canvas.findByRole("log", { name: "Transcript" }));
    const made = await transcript.findByRole("button", { name: "Made Boats this week" });
    await userEvent.click(made);
    await expect(made).toHaveAttribute("aria-expanded", "true");
    const text = transcript.getByRole("region", { name: "What Boats this week said" });
    await expect(await within(text).findByText("Tuesday")).toBeVisible();
    await expect(transcript.getByRole("link", { name: "Open Page" })).toHaveAttribute(
      "href",
      `/pages/${pageIds.workspace}`,
    );
    await userEvent.click(made);
    await userEvent.click(transcript.getByRole("button", { name: "Moved 2 Pages" }));
    const both = within(transcript.getByRole("list", { name: "Changed Pages" }));
    await expect(both.getAllByRole("listitem")).toHaveLength(2);
    // Refused, since the person had changed the same words; then on its way again.
    await expect(transcript.getByRole("button", { name: "Couldn't edit Landing" })).toBeVisible();
    // Folded or not, a line's name leads to the Page.
    const [refused, underWay] = transcript.getAllByRole("link", { name: "Landing" });
    await expect(refused).toHaveAttribute("href", `/pages/${landing.id}`);
    await expect(underWay!.closest("p")).toHaveTextContent(/^EditingLanding$/);
    await expect(transcript.getByRole("link", { name: boats.title })).toHaveAttribute(
      "href",
      `/pages/${boats.id}`,
    );
  },
});

/** While its turn goes on, an edit and a deletion that are done have a line each. */
export const AnEditedAndADeletedPage = meta.story({
  ...withPages,
  args: { chatId: wrote.changed.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const edited = await canvas.findByRole("button", { name: "Edited Landing" });
    const deleted = canvas.getByRole("button", { name: "Deleted Ropes and fenders" });
    // The name is a link over the button that folds the line open.
    const name = canvas.getByRole("link", { name: "Landing" });
    const { x, y, width, height } = name.getBoundingClientRect();
    await expect(document.elementFromPoint(x + width / 2, y + height / 2)).toBe(name);
    await expect(document.elementFromPoint(x - 20, y + height / 2)).toBe(edited);
    await userEvent.click(edited);
    const changed = canvas.getByRole("region", { name: "What changed in Landing" });
    await expect(await within(changed).findByText("Paint the bollards")).toBeVisible();
    await userEvent.click(deleted);
    await expect(
      canvas.getByText("Went into the Trash, with the 2 Pages inside it."),
    ).toBeVisible();
  },
});

/** What a turn changed in Pages and in files: the Pages first, each with what became of it. */
export const ChangedPagesAndFiles = meta.story({
  ...withPages,
  args: { chatId: wrote.pagesAndFiles.session.id },
  play: async ({ canvas }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(summary).toHaveTextContent(
      /^4 changed Pages2 changed files\+10−1Undo Page changes/,
    );
    const [pages, files] = within(summary).getAllByRole("list");
    await expect(pages).toHaveAccessibleName("Changed Pages");
    await expect(
      within(pages!)
        .getAllByRole("button")
        .map((row) => row.innerText.replaceAll(/\s+/g, " ").trim()),
    ).toEqual([
      "⚓ Landing",
      "Boats this week loom-reimagined › Landing New",
      "The quay in 2019 loom-reimagined › Landing › Old plans Moved",
      "Ropes and fenders Deleted",
    ]);
    await expect(within(files!).getAllByRole("listitem")).toHaveLength(2);
    await expect(canvas.queryByRole("button", { name: /^(Made|Moved|Edited|Deleted)/ })).toBeNull();
  },
});

/** The words in a part of the chat that went or came, a piece for each place. */
const wordsThat = (part: HTMLElement, tag: "ins" | "del") =>
  [...part.querySelectorAll(tag)].map((each) => each.textContent);

/** A changed Page folds open to its changed passages, as its history shows them. */
export const AChangedPageFoldedOpen = meta.story({
  ...withPages,
  args: { chatId: wrote.pagesAndFiles.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: summaryName }));
    const row = summary.getByRole("button", { name: /Landing$/ });
    row.focus();
    await userEvent.keyboard("{Enter}");
    await expect(row).toHaveAttribute("aria-expanded", "true");
    const changed = summary.getByRole("region", { name: "What changed in Landing" });
    await within(changed).findByText("Paint the bollards");
    // A link in it leads to the Page, by the name that has now.
    await expect(await within(changed).findByRole("link")).toHaveAttribute(
      "href",
      `/pages/${pageIds.long}`,
    );
    await expect(wordsThat(changed, "del")).toEqual([
      " the boats",
      "east",
      "at",
      "Tell the harbour master",
    ]);
    await expect(wordsThat(changed, "ins")).toEqual([
      "west",
      "two hours before",
      "Tell the harbour master",
      "Paint the bollards",
    ]);
    await expect(summary.getByRole("link", { name: "Open Page" })).toHaveAttribute(
      "href",
      `/pages/${pageIds.plan}`,
    );
  },
});

/** A picture and a PDF that Claude put into a Page, in the turn's summary, as they stand there. */
export const APictureClaudeAdded = meta.story({
  ...withPages,
  args: { chatId: wrote.pictureAdded.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: summaryName }));
    await userEvent.click(summary.getByRole("button", { name: /The quay wall$/ }));
    const region = summary.getByRole("region", { name: "What changed in The quay wall" });
    const changed = within(region);
    const picture = await changed.findByRole("img", { name: "The gauge at low water, on 3 May" });
    await waitFor(() => expect((picture as HTMLImageElement).naturalWidth).toBeGreaterThan(0));
    const pdf = changed.getByRole("link", { name: /^Survey 2026\.pdf/ });
    await expect(pdf.getBoundingClientRect().bottom).toBeLessThan(
      region.getBoundingClientRect().bottom,
    );
    // The green of what is new is behind all of it.
    await expect(getComputedStyle(pdf).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await expect(summary.getByRole("button", { name: "Undo Page changes" })).toBeVisible();
    await expect(summary.getByRole("button", { name: "Undo in The quay wall" })).toBeVisible();
  },
});

/** A new Page shows what it said, a moved one from where to where, a deleted one what went with it. */
export const ANewAMovedAndADeletedPage = meta.story({
  ...withPages,
  args: { chatId: wrote.pagesAndFiles.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: summaryName }));
    for (const name of [/New$/, /Moved$/, /Deleted$/]) {
      await userEvent.click(summary.getByRole("button", { name }));
    }
    const said = summary.getByRole("region", { name: "What Boats this week said" });
    await expect(await within(said).findByText(/^The Anna comes in/)).toBeVisible();
    await expect(said).toHaveTextContent("It goes on in the Page.");
    await expect(wordsThat(said, "ins")).toEqual([]);
    await expect(summary.getByText(/^In/)).toHaveTextContent(/^In loom-reimagined › Landing$/);
    await expect(summary.getByText(/^From/)).toHaveTextContent(
      "From loom-reimagined › Landing to loom-reimagined › Landing › Old plans",
    );
    await expect(
      summary.getByText("Went into the Trash, with the 2 Pages inside it."),
    ).toBeVisible();
  },
});

/** The words of each Page's row in a turn's summary. */
const pageRows = (summary: HTMLElement) =>
  within(within(summary).getByRole("list", { name: "Changed Pages" }))
    .getAllByRole("button", { expanded: false })
    .map((row) => row.innerText.replaceAll(/\s+/g, " ").trim());

type UndoAsked = Parameters<typeof client.session.undoTurn>[0];

/** The Undo of the four Pages in this chat, answered as the server answers it. */
const withUndo = (session: Session, ropesAreBack = false) => ({
  args: { chatId: session.id },
  beforeEach: [
    seeded((queryClient) => {
      seedPages(queryClient, ropesAreBack);
      queryClient.setMutationDefaults(orpc.session.undoTurn.mutationKey(), {
        mutationFn: async ({ turn, pageIds: only, again }: UndoAsked) => {
          const pages = [landing, boats, oldQuay, ropes]
            .filter(({ id }) => only?.includes(id) ?? true)
            .map((page): UndonePage => ({ ...page, undone: !again, left: [] }));
          if (pages.length === 4) {
            // The new Page goes into the Trash, and the deleted one comes out of it.
            const [out, gone] = again ? [boatsPage, ropesPage] : [ropesPage, boatsPage];
            queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (all = []) => [
              ...all.filter(({ id }) => id !== gone.id),
              out,
            ]);
            queryClient.setQueryData(trashQuery.queryKey, [inTheTrash(gone, { kind: "person" })]);
          }
          tell(session, { type: "turn-undone", turn, pages });
          return { pages };
        },
      });
    }),
  ],
});

/** What a turn changed in Pages can be undone: all of it at the head, and each Page where it is folded open. */
export const ATurnToUndo = meta.story({
  ...withUndo(wrote.pages.session),
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(within(summary).getByRole("button", { name: "Undo Page changes" })).toBeVisible();
    await userEvent.click(within(summary).getByRole("button", { name: /Landing$/ }));
    await expect(within(summary).getByRole("button", { name: "Undo in Landing" })).toBeVisible();
  },
});

/** Undone: the new Page is in the Trash, the deleted one is back, and the button does it all again. */
export const AnUndoneTurn = meta.story({
  ...withUndo(wrote.pages.session),
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    const before = pageRows(summary);
    const button = within(summary).getByRole("button", { name: "Undo Page changes" });
    const undone = [
      "⚓ Landing Undone",
      "Boats this week In the Trash",
      "The quay in 2019 Undone",
      "Ropes and fenders Undone",
    ];
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAccessibleName("Redo Page changes"));
    await expect(button).toHaveFocus();
    await expect(pageRows(summary)).toEqual(undone);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(button).toHaveAccessibleName("Undo Page changes"));
    await expect(pageRows(summary)).toEqual(before);
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(pageRows(summary)).toEqual(undone));
    await expect(within(summary).getByRole("status")).toBeEmptyDOMElement();
  },
});

const rowsBy = chatsChangingRows;
/** The Database and its rows are there, as Claude made them. */
const withRows = (rows: typeof tenRows) => ({
  beforeEach: [
    seeded((queryClient) => {
      seedPages(queryClient);
      queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (all = []) => [
        ...all,
        databasePage,
        ...rows.map(({ page }) => page),
      ]);
    }),
  ],
});

/** Claude makes a Database and rows in it, and changes one: rows are named by their Database. */
export const ChangingRows = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.making.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const made = await canvas.findByRole("button", { name: "Made Jobs in the garden" });
    await userEvent.click(made);
    await expect(canvas.getByText(/^Properties:/)).toHaveTextContent("Who, Hours, Done, Due");
    await expect(canvas.getByRole("link", { name: "Open Database" })).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "Made 50 rows of Jobs in the garden" }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Edited Mend the fence" }));
    const changed = canvas.getByRole("group", { name: "Values of Mend the fence" });
    await expect(wordsThat(changed, "del")).toEqual(["Kim", "16 Dec 2026"]);
    await expect(wordsThat(changed, "ins")).toEqual(["Robin", "Yes"]);
  },
});

/** Claude set up a Database: what it did to it, a line each, in the turn's summary. */
export const SettingUpADatabase = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.settingUp.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await userEvent.click(within(summary).getByRole("button", { name: /^Jobs in the garden/ }));
    const did = within(summary).getByRole("list", { name: "Setup of Jobs in the garden" });
    await expect(
      within(did)
        .getAllByRole("listitem")
        .map((each) => each.textContent),
    ).toEqual([
      "Renamed Small to An hour in Size",
      "Added A week to Size",
      "Added State, so 10 rows are Tasks now",
      "Added Shop",
    ]);
    await expect(within(summary).getByRole("link", { name: "Open Database" })).toBeVisible();
    await expect(
      within(summary).getByRole("button", { name: "Undo in Jobs in the garden" }),
    ).toBeVisible();
  },
});

const settingUp = rowsBy.settingUp.session;
/**
 * Undone: rows that were filled in since are named with the Database, a few of them, and
 * so is a value that is back under another name.
 */
export const UndoneInADatabase = meta.story({
  args: { chatId: settingUp.id },
  beforeEach: [
    ...withRows(tenRows).beforeEach,
    seeded((queryClient) =>
      queryClient.setMutationDefaults(orpc.session.undoTurn.mutationKey(), {
        mutationFn: async ({ turn, again }: UndoAsked) => {
          const left: UndonePage["left"] = tenRows
            .slice(0, 5)
            .map(({ page }) => ({ what: "held", property: "Size", row: page.title }));
          left.push({ what: "renamed", name: "Small", now: "Small 2", property: "Size" });
          const { id, title } = databasePage;
          const pages = [{ id, title, undone: !again, left }];
          tell(settingUp, { type: "turn-undone", turn, pages });
          return { pages };
        },
      }),
    ),
  ],
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await userEvent.click(within(summary).getByRole("button", { name: "Undo Page changes" }));
    await waitFor(() =>
      expect(within(summary).getByRole("status")).toHaveTextContent(
        "Jobs in the garden: Size of Prune the apple trees, Size of Mend the fence, " +
          "Size of Order seed potatoes, Size of 2 more rows and " +
          "the name Small in Size (it is back as Small 2)",
      ),
    );
  },
});

/** The same, when a rule of the person's own has Claude ask first. */
export const AskedToSetUpADatabase = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.askedToSetUp.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Set up this Database\?Jobs in the garden/);
    for (const line of [
      "Add State (Status), so every row is a Task; In progress: Under way",
      "Add Shop (Web address)",
      "Size: rename Small to An hour",
      "Size: add A week",
      "After: link to Pages only from Jobs in the garden",
      "After: link to one Page at most",
    ]) {
      await expect(within(card).getByText(line)).toBeVisible();
    }
  },
});

/**
 * Claude looks at a CSV file, brings it in and says how many rows came; the same file
 * again brings nothing new, and one it can't read says why.
 */
export const ImportingAFile = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.importing.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const imported = "Imported jobs-2027.csv into Jobs in the garden";
    await userEvent.click(await canvas.findByRole("button", { name: imported }));
    await expect(canvas.getByText("214 rows").parentElement).toHaveTextContent(
      "214 rows from jobs-2027.csv",
    );
    await expect(canvas.getByText(/^New Properties:/)).toHaveTextContent("Cost");
    await expect(canvas.getByText("There already: 12 rows")).toBeVisible();
    await expect(canvas.getByText("Left empty, as they didn't fit: 3 values")).toBeVisible();
    await expect(canvas.getByText("nothing new")).toBeVisible();
  },
});

/** The same in the turn's summary, with a Database that was made of a file. One Undo is for all its rows. */
export const ImportedFiles = meta.story({
  ...withRows([{ page: plantsPage, values: {} }, ...tenRows]),
  args: { chatId: rowsBy.imported.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await userEvent.click(within(summary).getByRole("button", { name: /^Jobs in the garden/ }));
    await expect(
      within(summary).getByRole("button", { name: "Undo in Jobs in the garden" }),
    ).toBeVisible();
    const plants = within(summary).getByRole("button", { name: /^Plant list/ });
    await expect(plants).toHaveTextContent(/New$/);
    await userEvent.click(plants);
    await expect(within(summary).getByText(/^In/)).toHaveTextContent("In loom-reimagined");
    await expect(
      within(summary).getByText("Left out, for a value that didn't fit: 1 row"),
    ).toBeVisible();
  },
});

/** A rule of the person's own has Claude ask first: where each column goes, and what doesn't fit. */
export const AskedToImportAFile = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.askedToImport.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Import this file\?jobs-2027.csvintoJobs in the garden/);
    for (const line of [
      "Job becomes Title",
      "By whom becomes Who",
      "Cost becomes a new Property, Cost (Number, shown as Euro)",
      "A row is there already when Job and By whom are the same",
      "Values that don't fit are left empty",
    ]) {
      await expect(within(card).getByText(line)).toBeVisible();
    }
  },
});

/** Claude looked what a Button would do, without pressing it. It changed nothing, so nothing folds open. */
export const TryingOutADatabase = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.tryingOut.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const [tried, onACopy] = (await canvas.findAllByText("Tried out")).map(
      (each) => each.parentElement!,
    ) as [HTMLElement, HTMLElement];
    await expect(onACopy).toHaveTextContent("Tried out3 steps on a copy");
    await expect(within(tried).getByRole("link", { name: "Jobs in the garden" })).toBeVisible();
    await expect(canvas.getByText("Trying out")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /^Couldn't try out/ }));
    await expect(canvas.getByText("Paid is no Button.")).toBeVisible();
  },
});

/** What worked on a copy, done for the person: what it made folds open, as of any other call. */
export const TakingOverFromACopy = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.takingOver.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const line = await canvas.findByRole("button", { name: /^Took over 2 steps from a copy/ });
    await userEvent.click(line);
    await expect(canvas.getByRole("link", { name: "Open Database" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /^Couldn't take over 1 step/ }));
    await expect(canvas.getByText(/^There is no step 9/)).toBeVisible();
  },
});

/** What Claude brought back says where it was, and its last turn is undone without naming each Page. */
export const RestoringPages = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.restoring.session.id },
  play: async ({ canvas, userEvent }) => {
    await openSteps(canvas, userEvent);
    const searched = (await canvas.findByText("Looked through")).parentElement!;
    await expect(searched).toHaveTextContent("the Trash for “rope”");
    await expect(canvas.getByText("Undid").parentElement!).toHaveTextContent(
      "Undidits last changes to Pages",
    );
    const [fromTrash, toVersion] = canvas.getAllByRole("button", { name: /^Restored/ });
    await userEvent.click(fromTrash!);
    await expect(canvas.getByText(/^Came back out of the Trash, with .*2/)).toBeVisible();
    await userEvent.click(toVersion!);
    await expect(canvas.getByText(/^Went back to the Version of/)).toBeVisible();
  },
});

/** Asked first, each Page stands there with what it goes back to. */
export const AskedToRestorePages = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.askedToRestore.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Restore these 2 Pages\?/);
    await expect(card).toHaveTextContent("Back to an earlier Version, number 12");
  },
});

/** Asked first, the person reads which steps those are. */
export const AskedToTakeOver = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.askedToTakeOver.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Do this for you, as on the copy\?2 steps from a copy/);
    await expect(card).toHaveTextContent("Steps 1 and 3 of what it did on the copy");
  },
});

/** A rule of the person's own has Claude ask first. */
export const AskedToTryOutADatabase = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.askedToTryOut.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Try out this Database\?Jobs in the garden/);
  },
});

/** The same for steps on a copy. */
export const AskedToTryOutOnACopy = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.askedToTryOnACopy.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Try this out on a copy\?3 steps on a copy/);
  },
});

/** Another type and a deleted Property say what is kept, and a row that left what stayed behind. */
export const DatabaseGivenTypesByClaude = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.changingTypes.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await userEvent.click(within(summary).getByRole("button", { name: /^Jobs in the garden/ }));
    const did = within(summary).getByRole("list", { name: "Setup of Jobs in the garden" });
    await expect(did).toHaveTextContent("Changed Hours to Checkbox");
    await expect(did).toHaveTextContent("Kept the old values in the Trash, as Hours (Number)");
    await userEvent.click(within(summary).getByRole("button", { name: /^Order seed potatoes/ }));
    await expect(within(summary).getByText(/^Without its values for/)).toHaveTextContent(
      "Without its values for Due and Size, which it has again once it is back",
    );
  },
});

/** Before it does, how many values it would empty. */
export const AskedToChangeTypes = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.askedToChangeTypes.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    for (const line of [
      "Add Cost (Number, shown as Euro, with no decimals)",
      "Change Hours to Checkbox. Up to 6 values would be empty; the old ones go to the Trash.",
      "Delete Who, into the Trash",
      "Share: shown as Percent",
      "Share: with decimals as needed",
    ]) {
      await expect(within(card).getByText(line)).toBeVisible();
    }
  },
});

/** Views Claude made and changed, by name, with one Undo. */
export const DatabaseGivenViewsByClaude = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.makingViews.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await userEvent.click(within(summary).getByRole("button", { name: /^Jobs in the garden/ }));
    const did = within(summary).getByRole("list", { name: "Setup of Jobs in the garden" });
    await expect(did).toHaveTextContent("Added the View “This week”");
    await expect(did).toHaveTextContent("Renamed the View “Table” to “All jobs”");
    await expect(
      within(summary).getByRole("button", { name: "Undo in Jobs in the garden" }),
    ).toBeVisible();
  },
});

/** Before it does, all that is asked of them, in words. */
export const AskedToMakeViews = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.askedToMakeViews.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    for (const line of [
      "Add the View “This week”",
      "Put “This week” last",
      "“This week”: rows where Due is in the next 7 days and State is not any under Done and (Hours is less than 3 or Hours is empty)",
      "“This week”: sorted by Due, then Hours (the other way around)",
      "“This week”: shows the title, Due, Who",
      "Rename the View “Table” to “All jobs”",
    ]) {
      await expect(within(card).getByText(line)).toBeVisible();
    }
  },
});

/** A row Claude made, in the turn's summary: its Database beside it, folded open what it holds. */
export const ARowMadeByClaude = meta.story({
  ...withRows(tenRows),
  args: { chatId: rowsBy.oneRow.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(summary).toHaveTextContent(/^1 changed row/);
    await expect(pageRows(summary)).toEqual([
      "Mend the fence loom-reimagined › Jobs in the garden New",
    ]);
    const shown = within(summary);
    await userEvent.click(shown.getByRole("button", { name: /^Mend the fence/ }));
    await expect(shown.getByText(/^Hours:/)).toHaveTextContent("Hours: 6");
    // The day itself: what a chat says still holds next week.
    await expect(shown.getByText(/^Due:/)).toHaveTextContent("Due: 16 Dec 2026");
    await expect(shown.getByRole("region", { name: "What Mend the fence said" })).toBeVisible();
    await expect(shown.getByRole("button", { name: "Undo in Mend the fence" })).toBeVisible();
  },
});

/** Many rows are one line under their Database, which folds open to ten of them. */
export const FiftyRowsMadeByClaude = meta.story({
  ...withRows(sixtyRows.slice(0, 50)),
  args: { chatId: rowsBy.manyRows.session.id },
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(summary).toHaveTextContent(/^2 changed Pages50 changed rows/);
    await expect(pageRows(summary)).toEqual(["Jobs in the garden 50 rows New", "⚓ Landing"]);
    const shown = within(summary);
    await userEvent.click(shown.getByRole("button", { name: /^Jobs in the garden/ }));
    const rows = within(shown.getByRole("list", { name: "Rows of Jobs in the garden" }));
    await expect(rows.getAllByRole("listitem")).toHaveLength(10);
    await expect(shown.getByRole("button", { name: "Show 40 more" })).toBeVisible();
    await expect(shown.getByRole("button", { name: "Undo in Jobs in the garden" })).toBeVisible();
  },
});

/** All fifty: "Show more" is gone, and the first one it showed has the focus. */
export const AllFiftyRowsMadeByClaude = meta.story({
  ...withRows(sixtyRows.slice(0, 50)),
  args: { chatId: rowsBy.manyRows.session.id },
  play: async ({ canvas, userEvent }) => {
    const shown = within(await canvas.findByRole("group", { name: summaryName }));
    await userEvent.click(shown.getByRole("button", { name: /^Jobs in the garden/ }));
    const rows = within(shown.getByRole("list", { name: "Rows of Jobs in the garden" }));
    await userEvent.click(shown.getByRole("button", { name: "Show 40 more" }));
    await expect(rows.getAllByRole("listitem")).toHaveLength(50);
    await expect(rows.getByRole("button", { name: /^Bed 11/ })).toHaveFocus();
  },
});

/** What was changed since stays as it is, and the summary names it for as long as the Undo stands. */
export const ATurnUndoneInPart = meta.story({
  ...withUndo(wrote.undoneInPart.session, true),
  play: async ({ canvas }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(pageRows(summary)).toEqual([
      "⚓ Landing Undone in part",
      "Boats this week Left as it is",
      "The quay in 2019 Undone",
      "Ropes and fenders Undone",
    ]);
    const left = within(summary).getByRole("status", { name: "Left as it is" });
    await expect(
      within(left)
        .getAllByRole("listitem")
        .map((page) => page.textContent),
    ).toEqual([
      "Landing: “Boats land at the west side, three hours before high water.” and its title",
      "Boats this week: the whole Page",
    ]);
    await expect(within(summary).getByRole("button", { name: "Redo Page changes" })).toBeVisible();
  },
});

/** One Page undone where it is folded open: the others stay changed, and the head's Undo is for them. */
export const APageUndoneAlone = meta.story({
  ...withUndo(wrote.pages.session),
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    const row = within(summary).getByRole("button", { name: /Landing$/ });
    await userEvent.click(row);
    await userEvent.click(within(summary).getByRole("button", { name: "Undo in Landing" }));
    await expect(
      await within(summary).findByRole("button", { name: "Redo in Landing" }),
    ).toHaveFocus();
    await expect(row).toHaveAccessibleName("Landing Undone");
    await expect(pageRows(summary)).toEqual([
      "Boats this week loom-reimagined › Landing New",
      "The quay in 2019 loom-reimagined › Landing › Old plans Moved",
      "Ropes and fenders Deleted",
    ]);
    await expect(within(summary).getByRole("button", { name: "Undo Page changes" })).toBeVisible();
  },
});

/** After 30 days the single changes are gone, and Undo with them. */
export const ATurnTooOldToUndo = meta.story({
  ...withUndo(wrote.monthAgo.session),
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(summary).toHaveTextContent(/^4 changed PagesUndo ended after 30 days/);
    await userEvent.click(within(summary).getByRole("button", { name: /Landing$/ }));
    await expect(within(summary).getByRole("link", { name: "Open Page" })).toBeVisible();
    await expect(within(summary).queryByRole("button", { name: /^Undo/ })).toBeNull();
  },
});

/** A Page that left the Trash for good has nothing to undo; the others still have. */
export const AChangedPageDeletedForGood = meta.story({
  args: { chatId: wrote.pages.session.id },
  beforeEach: [
    seeded((queryClient) => {
      seedPages(queryClient);
      queryClient.setQueryData(trashQuery.queryKey, []);
    }),
  ],
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    const ropesRow = within(summary).getByRole("button", { name: /^Ropes and fenders/ });
    await expect(ropesRow).toHaveAccessibleName("Ropes and fenders Deleted for good");
    await userEvent.click(ropesRow);
    await expect(within(summary).queryByRole("button", { name: /^Undo in/ })).toBeNull();
    await expect(within(summary).getByRole("button", { name: "Undo Page changes" })).toBeVisible();
  },
});

/** An Undo the server refuses: nothing changed, and it says why. */
export const AnUndoThatFails = meta.story({
  decorators: [
    (Story) => (
      <>
        <Story />
        <Toaster />
      </>
    ),
  ],
  args: { chatId: wrote.pages.session.id },
  beforeEach: [
    seeded((queryClient) => {
      seedPages(queryClient);
      queryClient.setMutationDefaults(orpc.session.undoTurn.mutationKey(), {
        mutationFn: () => Promise.reject(new Error("Claude is still at work in this turn.")),
      });
    }),
  ],
  play: async ({ canvas, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    const button = within(summary).getByRole("button", { name: "Undo Page changes" });
    await userEvent.click(button);
    const toast = await screen.findByText("Couldn't undo the changes");
    await waitFor(() => expect(toast).toBeVisible());
    await expect(screen.getByText("Claude is still at work in this turn.")).toBeVisible();
    await expect(button).toHaveAccessibleName("Undo Page changes");
  },
});

/** The person's own rule has Claude ask before it edits: the card shows all it would change. */
export const AskedToEditAPage = meta.story({
  ...withPages,
  args: { chatId: wrote.askedToEdit.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Edit this Page\?The quay wallNew title: The west wall/);
    await expect(wordsThat(card, "ins")).toEqual(["Ropes need something to hold"]);
    await expect(within(card).getByRole("button", { name: "Allow" })).toBeEnabled();
  },
});

/** The same for a Page with a picture from the Worktree in it, which the card names. */
export const AskedToMakeAPageWithAPicture = meta.story({
  ...withPages,
  args: { chatId: wrote.askedToMake.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent("The new gauge, shots/gauge.png");
    await expect(within(card).queryByRole("img", { name: "The new gauge" })).toBeNull();
  },
});

/** An edit that puts one picture in the place of another names both the same way. */
export const AskedToSwapAPicture = meta.story({
  ...withPages,
  args: { chatId: wrote.askedToSwap.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(wordsThat(card, "del")).toEqual(["gauge at low water.jpg"]);
    await expect(card).toHaveTextContent("The new gauge, shots/gauge.png");
    await expect(card).not.toHaveTextContent("![");
  },
});

/** A cover is shown before it is on the Page, not told in values. */
export const AskedForACover = meta.story({
  ...withPages,
  args: { chatId: wrote.askedToCover.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(within(card).getByRole("img", { name: "A gradient" })).toBeVisible();
    await expect(card).not.toHaveTextContent("#2b2d42");
    await expect(card).toHaveTextContent("Color: #8d6b94, soft tint");
    await expect(card).toHaveTextContent("Cards: Views, corners of 14 px");
  },
});

/** The words for a photo leave this computer, so it asks as before a search of the web. */
export const AskedForPhotos = meta.story({
  ...withPages,
  args: { chatId: wrote.askedForPhotos.session.id },
  play: async ({ canvas }) => {
    const card = await canvas.findByRole("region", { name: "Approval" });
    await expect(card).toHaveTextContent(/^Look for photos on Pexels\?“calm sea at dawn”/);
  },
});

/** Once it looked, a quiet line says for what. */
export const LookedForPhotos = meta.story({
  ...withPages,
  args: { chatId: wrote.photoTaken.session.id },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("“calm sea at dawn”")).toBeVisible();
    await expect(canvas.getByRole("main")).toHaveTextContent(
      /Looked for photos of\s*“calm sea at dawn”/,
    );
  },
});

/** What Claude did to a cover stands with its other changes. */
export const ACoverAdded = meta.story({
  ...withPages,
  args: { chatId: wrote.coverAdded.session.id },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /The quay wall/ }));
    await expect(await canvas.findByRole("img", { name: "A gradient" })).toBeVisible();
    const page = canvas.getByRole("region", { name: /The quay wall/ });
    await expect(page).toHaveTextContent(/Color:\s*#3d7ea6, soft tint\s*#8d6b94, soft tint/);
    await expect(page).toHaveTextContent(/Headings:\s*main color, small, with a line/);
    await expect(canvas.getByText("Full width")).toBeVisible();
  },
});

/** Words typed while Claude works bring Send back, beside Stop: they wait for the turn. */
export const WritingWhileClaudeWorks = meta.story({
  args: { chatId: states.editing.session.id },
  play: async ({ canvas, userEvent }) => {
    const form = await canvas.findByRole("form", { name: "Send a message" });
    await userEvent.type(within(form).getByRole("textbox", { name: "Message" }), "And the docs");
    await expect(within(form).getByRole("button", { name: "Send" })).toBeEnabled();
    await expect(within(form).getByRole("button", { name: "Stop" })).toBeEnabled();
  },
});

const onAPhone = { globals: { viewport: { value: "phone" } } } as const;

/** Nothing of a page is wider than the phone. */
async function fitsThePhone(canvasElement: HTMLElement) {
  const page = canvasElement.ownerDocument.documentElement;
  await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
}

/** A diff on a phone: long lines wrap instead of scrolling the page sideways. */
export const ADiffOnAPhone = meta.story({
  ...onAPhone,
  args: { chatId: states.twoFiles.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await userEvent.click(within(summary).getByRole("button", { name: /^fetch\.ts/ }));
    const diff = await within(summary).findByRole("region", { name: /^Changes in/ });
    await waitFor(() => expect(changedPart(diff, "addition")).toBeVisible());
    await fitsThePhone(canvasElement);
  },
});

/** A permission on a phone: its answers one under the other. */
export const APermissionOnAPhone = meta.story({
  ...onAPhone,
  args: { chatId: states.command.session.id },
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("region", { name: "Approval" })).toBeVisible();
    await fitsThePhone(canvasElement);
  },
});

/**
 * The lines of Loom's own tools on a phone: a long title is cut, and a link is large
 * enough to tap. The words searched for stand whole once their line is folded open.
 */
export const ReadingPagesOnAPhone = meta.story({
  ...onAPhone,
  ...withPages,
  args: { chatId: states.readingPages.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await openSteps(canvas, userEvent);
    const reading = await canvas.findByRole("link", { name: "The quay wall" });
    await expect(reading).toBeVisible();
    const words = canvas.getByText("“boats quay”");
    const isCut = () => words.scrollWidth > words.clientWidth;
    await expect(isCut()).toBe(true);
    await userEvent.click(canvas.getByRole("button", { name: /^Searched Pages for/ }));
    await expect(isCut()).toBe(false);
    await fitsThePhone(canvasElement);
  },
});

const linesOf = (element: HTMLElement) =>
  Math.round(element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight));

/** The same for a picture and a PDF: each stays one line, in which long names give way. */
export const LookingAtAPictureAndAPdfOnAPhone = meta.story({
  ...onAPhone,
  ...withPages,
  args: { chatId: states.lookingAtFiles.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await openSteps(canvas, userEvent);
    await expect(await looked(canvas)).toHaveLength(3);
    for (const name of ["gauge at low water.jpg", "Survey 2026.pdf"]) {
      await expect(linesOf(canvas.getByText(name))).toBe(1);
    }
    await fitsThePhone(canvasElement);
  },
});

/** Folded open to say why, the line of a picture Claude couldn't see stays one line. */
export const APictureClaudeCouldNotSeeOnAPhone = meta.story({
  ...onAPhone,
  ...withPages,
  args: { chatId: states.pictureNotSeen.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Couldn't look at/ }));
    await expect(canvas.getByRole("region", { name: "Error" })).toBeVisible();
    await expect(linesOf(canvas.getByText("IMG_4711.jpg"))).toBe(1);
    await fitsThePhone(canvasElement);
  },
});

/** A picture Claude added, on a phone, and a file whose size stands at the end of its line. */
export const APictureClaudeAddedOnAPhone = meta.story({
  ...onAPhone,
  ...withPages,
  args: { chatId: wrote.pictureAdded.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: summaryName }));
    await userEvent.click(summary.getByRole("button", { name: /The quay wall$/ }));
    await expect(await summary.findByRole("img", { name: /^The gauge/ })).toBeVisible();
    const pdf = summary.getByRole("link", { name: /^Survey 2026\.pdf/ });
    await expect(linesOf(within(pdf).getByText("Survey 2026.pdf"))).toBe(1);
    const size = within(pdf).getByText("340 KB").getBoundingClientRect();
    await expect(pdf.getBoundingClientRect().right - size.right).toBeLessThan(16);
    await fitsThePhone(canvasElement);
  },
});

/** What a turn changed on a phone, a Page folded open: names give way, what became of it stays. */
export const ChangedPagesOnAPhone = meta.story({
  ...onAPhone,
  ...withPages,
  args: { chatId: wrote.pagesAndFiles.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: summaryName }));
    await userEvent.click(summary.getByRole("button", { name: /Landing$/ }));
    await expect(await summary.findByText("Paint the bollards")).toBeVisible();
    await expect(summary.getByText("Moved")).toBeVisible();
    await fitsThePhone(canvasElement);
  },
});

/** Where a Page was put, on a phone: beside its name the end of the way, folded open all of it. */
export const WhereAPageWasPutOnAPhone = meta.story({
  ...onAPhone,
  ...withPages,
  args: { chatId: wrote.pagesAndFiles.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: summaryName }));
    const row = summary.getByRole("button", { name: /Moved$/ });
    const place = within(row).getByText("loom-reimagined › Landing › Old plans");
    const [way, shown] = [place, place.parentElement!].map((each) => each.getBoundingClientRect());
    await expect(way!.left).toBeLessThan(shown!.left);
    await expect(way!.right).toBeLessThanOrEqual(shown!.right + 1);
    for (const each of [summary.getByRole("button", { name: /New$/ }), row]) {
      await userEvent.click(each);
    }
    await expect(summary.getByText(/^In/)).toHaveTextContent(/^In loom-reimagined › Landing$/);
    await expect(summary.getByText(/^From/)).toHaveTextContent(/Landing › Old plans$/);
    await fitsThePhone(canvasElement);
  },
});

/** Rows Claude made, on a phone. */
export const RowsMadeOnAPhone = meta.story({
  ...onAPhone,
  ...withRows(sixtyRows.slice(0, 50)),
  args: { chatId: rowsBy.manyRows.session.id },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const summary = within(await canvas.findByRole("group", { name: summaryName }));
    await userEvent.click(summary.getByRole("button", { name: /^Jobs in the garden/ }));
    await userEvent.click(summary.getByRole("button", { name: /^Bed 1 / }));
    await expect(await summary.findByText(/^Hours:/)).toBeVisible();
    // Under its Database nothing says again where it is.
    await expect(summary.queryByText(/^In /)).not.toBeInTheDocument();
    await fitsThePhone(canvasElement);
  },
});

/** An Undo that left something as it is, on a phone. */
export const ATurnUndoneInPartOnAPhone = meta.story({
  ...onAPhone,
  ...withUndo(wrote.undoneInPart.session, true),
  play: async ({ canvas, canvasElement }) => {
    const summary = await canvas.findByRole("group", { name: summaryName });
    await expect(within(summary).getByText("Undone in part")).toBeVisible();
    await expect(within(summary).getByRole("button", { name: "Redo Page changes" })).toBeVisible();
    await fitsThePhone(canvasElement);
  },
});

/** A new chat on a phone. */
export const ANewChatOnAPhone = meta.story({
  ...onAPhone,
  render: () => <NewChatPage checkout={{ projectId: "loom" }} />,
  play: async ({ canvas, canvasElement }) => {
    await expect(await canvas.findByRole("form", { name: "Start a Chat" })).toBeVisible();
    await fitsThePhone(canvasElement);
  },
});
