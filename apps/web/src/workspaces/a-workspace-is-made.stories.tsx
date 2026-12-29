import type { Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { writtenIn } from "../../.storybook/message-box.ts";
import preview from "../../.storybook/preview.tsx";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { orpc } from "../rpc/client.ts";
import { useNew } from "../shell/new-store.ts";
import { useNewWorkspaceStore } from "./new-workspace-store.ts";
import { sampleWorkspace, seedSampleWorkspace, workingChat } from "./workspace-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "./workspaces-query.ts";

// New Workspace over the app, from Create until the server has made the Workspace.

const { loaders, parameters } = appAt("/projects/loom");
const resetStores = () => {
  useComposerStore.setState(useComposerStore.getInitialState());
  useNewWorkspaceStore.setState(useNewWorkspaceStore.getInitialState());
};

const meta = preview.meta({
  parameters: { ...parameters, layout: "fullscreen" },
  loaders,
  beforeEach: [
    seeded((queryClient) => {
      const undo = seedSampleWorkspace(queryClient);
      queryClient.setQueryData(workspacesQuery.queryKey, []);
      queryClient.setQueryData(
        orpc.workspace.baseBranches.queryKey({ input: { projectId: "loom" } }),
        { default: "main", branches: [{ name: "main", remote: true }], prefix: "pascalklassen" },
      );
      queryClient.setQueryData(
        orpc.workspace.createFrom.queryKey({
          input: { projectId: "loom", query: "", among: "all" },
        }),
        {
          items: [],
          branches: [{ name: "main", remoteOnly: false, checkedOut: null }],
          elsewhere: null,
          githubError: null,
        },
      );
      return undo;
    }),
    () => {
      resetStores();
      return resetStores;
    },
  ],
});

/** What the server makes: its Worktree isn't there yet, and with a first message its chat neither. */
const made: Workspace = {
  ...sampleWorkspace,
  state: "creating",
  worktree: null,
  sessionId: null,
  firstMessageWaits: true,
};
const says = (workspace: Workspace) =>
  seedWorkspaceStream({ workspace, output: { setup: "", check: "" }, sessions: [] });

/** Making one hangs until the story lets the server answer. */
function hangingCreate(loaded: Record<string, unknown>, workspace = made) {
  const queryClient = loaded.queryClient as QueryClient;
  const answer = Promise.withResolvers<Workspace>();
  queryClient.setMutationDefaults(orpc.workspace.create.mutationKey(), {
    mutationFn: () => answer.promise,
  });
  queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all) =>
    all!.filter(({ workspaceId }) => workspaceId !== workspace.id),
  );
  says(workspace);
  const becomes = (next: Workspace) => {
    queryClient.setQueryData(workspacesQuery.queryKey, [next]);
    says(next);
  };
  return {
    makes: () => answer.resolve(workspace),
    refuses: () => answer.reject(new Error("The disk is full")),
    /** The Worktree is there, and Claude starts on the first message. */
    startsClaude: () => {
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all) => [...all!, workingChat]);
      becomes(sampleWorkspace);
    },
    /** The Worktree is there, for the person to work in. */
    isReady: () => becomes({ ...sampleWorkspace, sessionId: null }),
  };
}

type Canvas = ReturnType<typeof within>;
async function newWorkspace(canvas: Canvas): Promise<Canvas> {
  await canvas.findByRole("heading", { name: "loom-reimagined", level: 1 });
  useNew.getState().setWorkspaceIn("loom");
  const dialog = await screen.findByRole("dialog", { name: "New Workspace" });
  await waitFor(() => expect(dialog.getAnimations().length).toBe(0));
  return within(dialog);
}
const message = (dialog: Canvas) => dialog.getByRole("textbox", { name: "First message" });
const isClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const itsPage = (canvas: Canvas) =>
  canvas.findByRole("heading", { name: sampleWorkspace.title, level: 1 });

/** What the person writes after Create is their next message, and goes along to the Workspace's chat. */
export const TypedWhileItIsMade = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    const server = hangingCreate(loaded);
    const dialog = await newWorkspace(canvas);
    await userEvent.type(message(dialog), "Fit a phone{Control>}{Enter}{/Control}");
    await expect(writtenIn(message(dialog))).toBe("");
    await userEvent.keyboard("And a tablet");
    server.makes();
    await isClosed();
    await expect(await itsPage(canvas)).toBeVisible();
    server.startsClaude();
    await expect(writtenIn(await canvas.findByRole("textbox", { name: "Message" }))).toBe(
      "And a tablet",
    );
    await expect(canvas.getByRole("log", { name: "Transcript" })).toHaveTextContent(
      "Counting the routes",
    );
  },
});

/** Without a first message no chat starts, and what was written since waits in the box that starts one. */
export const TypedWhileOneToWorkInIsMade = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    const { firstMessageWaits: _none, ...workspace } = made;
    const server = hangingCreate(loaded, workspace);
    const dialog = await newWorkspace(canvas);
    await userEvent.type(
      dialog.getByRole("textbox", { name: "Name" }),
      "Fit a phone{Control>}{Enter}{/Control}",
    );
    await userEvent.type(message(dialog), "And a tablet");
    server.makes();
    await isClosed();
    await itsPage(canvas);
    server.isReady();
    await expect(writtenIn(await canvas.findByRole("textbox", { name: "Message" }))).toBe(
      "And a tablet",
    );
  },
});

/** Somebody who closed the dialog stays where they are, and what they wrote since is in it the next time. */
export const ClosedWhileItIsMade = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    const server = hangingCreate(loaded);
    const dialog = await newWorkspace(canvas);
    await userEvent.type(message(dialog), "Fit a phone{Control>}{Enter}{/Control}");
    await userEvent.type(message(dialog), "Fix the login");
    await userEvent.keyboard("{Escape}");
    await isClosed();
    server.makes();
    const nav = within(canvas.getByRole("navigation", { name: "Sidebar" }));
    await expect(await nav.findByRole("link", { name: sampleWorkspace.title })).toBeVisible();
    await expect(canvas.getByRole("heading", { name: "loom-reimagined", level: 1 })).toBeVisible();
    await expect(writtenIn(message(await newWorkspace(canvas)))).toBe("Fix the login");
  },
});

/** Refused after the dialog was closed, it says so, and everything is in the dialog again. */
export const RefusedAfterItWasClosed = meta.story({
  play: async ({ canvas, loaded, userEvent }) => {
    const server = hangingCreate(loaded);
    const dialog = await newWorkspace(canvas);
    await userEvent.type(dialog.getByRole("textbox", { name: "Name" }), "Phones");
    await userEvent.type(message(dialog), "Fit a phone{Control>}{Enter}{/Control}");
    await userEvent.type(message(dialog), "And a tablet");
    await userEvent.keyboard("{Escape}");
    await isClosed();
    server.refuses();
    const said = await screen.findByText("Couldn't create the Workspace");
    await waitFor(() => expect(said).toBeVisible());
    const again = await newWorkspace(canvas);
    await expect(writtenIn(message(again))).toBe("Fit a phone\n\nAnd a tablet");
    await expect(again.getByRole("textbox", { name: "Name" })).toHaveValue("Phones");
  },
});
