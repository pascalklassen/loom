import type { Session } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { writtenIn } from "../../.storybook/message-box.ts";
import preview from "../../.storybook/preview.tsx";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { loadHighlighter } from "../code/highlighter.ts";
import { orpc } from "../rpc/client.ts";
import {
  olderChat,
  sampleWorkspace,
  seedSampleWorkspace,
  workingChat,
} from "./workspace-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "./workspaces-query.ts";

// A Workspace's page while another window starts a further chat in it, which
// is the Workspace's current one from then on.

const { loaders, parameters } = appAt(`/projects/loom/workspaces/${sampleWorkspace.id}`);
const resetComposers = () => useComposerStore.setState(useComposerStore.getInitialState());

/** The Workspace with `chats`, the first its current one. */
const withChats = (...chats: Session[]) =>
  seeded((queryClient) => {
    const undo = seedSampleWorkspace(queryClient, { sessionId: chats[0]?.id ?? null });
    queryClient.setQueryData(sessionsQuery.queryKey, chats);
    return undo;
  });

const meta = preview.meta({
  parameters: { ...parameters, layout: "fullscreen" },
  loaders: [...loaders, async () => void (await loadHighlighter())],
  beforeEach: [
    withChats(olderChat),
    () => {
      resetComposers();
      return resetComposers;
    },
  ],
});

/** What the server tells this window as `workingChat` starts elsewhere: its own stream may be first. */
async function startElsewhere(loaded: Record<string, unknown>) {
  const queryClient = loaded.queryClient as QueryClient;
  const workspace = { ...sampleWorkspace, sessionId: workingChat.id };
  seedWorkspaceStream({ workspace, output: { setup: "", check: "" }, sessions: [] });
  queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all) => [...all!, workingChat]);
  await new Promise((resolve) => setTimeout(resolve, 50));
  queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
}

type Canvas = ReturnType<typeof within>;
const message = (canvas: Canvas) => canvas.findByRole("textbox", { name: "Message" });
const transcript = (canvas: Canvas) => canvas.findByRole("log", { name: "Transcript" });

/**
 * The chat the person writes in stays, now on a page of its own, as every
 * further chat has one. It says that the new one works, and leads there.
 */
export const WhileThePersonWrites = meta.story({
  play: async ({ canvas, loaded, userEvent, step }) => {
    await expect(await transcript(canvas)).toHaveTextContent(/Three routes render a/);
    await userEvent.type(await message(canvas), "And phone");
    await userEvent.keyboard("{ArrowLeft>5/}");
    await startElsewhere(loaded);
    await step("The chat, its words and the caret stay", async () => {
      const status = await canvas.findByRole("status", { name: "Another chat is working" });
      await expect(
        await canvas.findByRole("heading", { name: olderChat.title, level: 1 }),
      ).toBeVisible();
      await expect(status).toHaveTextContent(workingChat.title);
      await expect(await transcript(canvas)).toHaveTextContent(/Three routes render a/);
      await userEvent.keyboard("the ");
      await expect(writtenIn(await message(canvas))).toBe("And the phone");
      await expect(await message(canvas)).toHaveFocus();
    });
    await step("The new chat is a press away, on the Workspace's page", async () => {
      const status = canvas.getByRole("status", { name: "Another chat is working" });
      await userEvent.click(within(status).getByRole("link", { name: workingChat.title }));
      await expect(
        await canvas.findByRole("heading", { name: sampleWorkspace.title, level: 1 }),
      ).toBeVisible();
      await waitFor(async () =>
        expect(await transcript(canvas)).toHaveTextContent("Counting the routes"),
      );
    });
    // Back, for the picture.
    await userEvent.click(canvas.getByRole("button", { name: "Back" }));
    await canvas.findByRole("status", { name: "Another chat is working" });
    await expect(writtenIn(await message(canvas))).toBe("And the phone");
  },
});

/** Nobody writes: the Workspace's page shows its new chat. */
export const WhileThePersonReads = meta.story({
  play: async ({ canvas, loaded }) => {
    await expect(await transcript(canvas)).toHaveTextContent(/Three routes render a/);
    await startElsewhere(loaded);
    await waitFor(async () =>
      expect(await transcript(canvas)).toHaveTextContent("Counting the routes"),
    );
    await expect(
      canvas.getByRole("heading", { name: sampleWorkspace.title, level: 1 }),
    ).toBeVisible();
  },
});

/** The same before the Workspace's first chat: what the person writes goes on as a new chat's message. */
export const WhileThePersonWritesTheFirstMessage = meta.story({
  beforeEach: withChats(),
  play: async ({ canvas, loaded, userEvent }) => {
    await canvas.findByText(/No agent works here yet/);
    await userEvent.type(await message(canvas), "Count the");
    await startElsewhere(loaded);
    await canvas.findByRole("status", { name: "Another chat is working" });
    await expect(await canvas.findByRole("heading", { name: "New chat", level: 1 })).toBeVisible();
    await userEvent.keyboard(" routes");
    await expect(writtenIn(await message(canvas))).toBe("Count the routes");
  },
});

/**
 * Nothing is written there yet: the first chat takes the message box's place, which
 * has the focus only because the Workspace opens on it. So a new Workspace's does.
 */
export const BeforeAnythingIsWritten = meta.story({
  beforeEach: withChats(),
  play: async ({ canvas, loaded }) => {
    await waitFor(async () => expect(await message(canvas)).toHaveFocus());
    await startElsewhere(loaded);
    await expect(await transcript(canvas)).toHaveTextContent("Counting the routes");
    await expect(
      canvas.getByRole("heading", { name: sampleWorkspace.title, level: 1 }),
    ).toBeVisible();
    await waitFor(async () => expect(await message(canvas)).toHaveFocus());
  },
});

/**
 * On a phone the focus was there without the person writing, and it stays away:
 * it would bring up the keyboard over the chat.
 */
export const BeforeAnythingIsWrittenOnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  beforeEach: withChats(),
  play: async ({ canvas, loaded }) => {
    await waitFor(async () => expect(await message(canvas)).toHaveFocus());
    await startElsewhere(loaded);
    await expect(await transcript(canvas)).toHaveTextContent("Counting the routes");
    await expect(await message(canvas)).not.toHaveFocus();
  },
});

/** Started here, the first chat shows on the Workspace's page, whichever the page hears of first. */
export const TheFirstChatFromHere = meta.story({
  beforeEach: withChats(),
  play: async ({ canvas, loaded, userEvent }) => {
    const answer = Promise.withResolvers<Session>();
    (loaded.queryClient as QueryClient).setMutationDefaults(
      orpc.workspace.startSession.mutationKey(),
      { mutationFn: () => answer.promise },
    );
    await userEvent.type(await message(canvas), "Count the routes{Enter}");
    await userEvent.type(await message(canvas), "And pages{ArrowLeft>5/}");
    await startElsewhere(loaded);
    answer.resolve(workingChat);
    await expect(await transcript(canvas)).toHaveTextContent("Counting the routes");
    await expect(
      canvas.getByRole("heading", { name: sampleWorkspace.title, level: 1 }),
    ).toBeVisible();
    await waitFor(async () => expect(await message(canvas)).toHaveFocus());
    await userEvent.keyboard("the ");
    await expect(writtenIn(await message(canvas))).toBe("And the pages");
  },
});

/** A dialog the person is in stays: the page moves on once it is closed. */
export const WithADialogOpen = meta.story({
  play: async ({ canvas, loaded, userEvent, step }) => {
    await expect(await transcript(canvas)).toHaveTextContent(/Three routes render a/);
    await userEvent.type(await message(canvas), "And the phone");
    await userEvent.click(canvas.getByRole("button", { name: "Land" }));
    const dialog = within(await screen.findByRole("dialog"));
    const title = dialog.getByRole("textbox", { name: "Commit title" });
    await userEvent.clear(title);
    await userEvent.type(title, "Fit a ");
    await startElsewhere(loaded);
    await step("The dialog and what is typed in it stay", async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await userEvent.keyboard("phone");
      await expect(title).toHaveValue("Fit a phone");
      await expect(title).toHaveFocus();
    });
    await step("Closed, the chat the person writes in goes on as its own page", async () => {
      await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
      await canvas.findByRole("status", { name: "Another chat is working" });
      await expect(writtenIn(await message(canvas))).toBe("And the phone");
    });
  },
});
