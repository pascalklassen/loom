import type { Session } from "@loom/contract";
import { expect, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { loadHighlighter } from "../code/highlighter.ts";
import { loomPathType, loomSelectionType, loomTabType } from "../workbench/drops.ts";
import {
  olderChat,
  sampleWorkspace,
  seedSampleWorkspace,
  workingChat,
} from "../workspaces/workspace-samples.ts";
import { ChatPage, NewChatPage } from "./chat-page.tsx";
import { sampleSessions } from "./chat-samples.ts";
import { useComposerStore } from "./composer-store.ts";

const [needsYou, idle] = sampleSessions as [Session, Session];
const inTheWorkspace = { projectId: "loom", workspaceId: sampleWorkspace.id };

function resetComposers() {
  useComposerStore.setState({ words: {}, chips: {}, waiting: [], agentComposer: null });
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
    seeded(seedSampleWorkspace),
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
      await canvas.findByText("That chat isn't in this Project. It may have been removed."),
    ).toBeVisible();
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

/** Another in a Workspace, while its current one works: it can't start yet. */
export const ANewChatInAWorkspace = meta.story({
  render: () => <NewChatPage checkout={inTheWorkspace} />,
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("form", { name: "Start a chat" })).toBeVisible();
    await expect(canvas.getByRole("status", { name: "Another chat is working" })).toBeVisible();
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
 * change, images and a file from the computer. Each can be removed before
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
          { kind: "attached", name: "spec.pdf", path: "C:\\Users\\me\\Desktop\\spec.pdf" },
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
    await expect(message).toHaveValue("");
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
