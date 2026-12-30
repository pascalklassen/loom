import type { Session } from "@loom/contract";
import type { UserEventObject } from "storybook/test";
import { expect, screen, waitFor, within } from "storybook/test";
import { appAt, cornerMore, seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { loadHighlighter } from "../code/highlighter.ts";
import { draftKey, useDrafts } from "../files/drafts.ts";
import { gitStatusKey } from "../git/git-query.ts";
import { orpc } from "../rpc/client.ts";
import { useWorkspaceCommands } from "./workspace-commands.ts";
import { doneWorkspace, seedSampleWorkspace } from "./workspace-samples.ts";

// The question before a Workspace closes, over its page, asked from the page's "…".

const { loaders, parameters } = appAt(`/projects/loom/workspaces/${doneWorkspace.id}`);

const meta = preview.meta({
  parameters: { ...parameters, layout: "fullscreen" },
  loaders: [...loaders, async () => void (await loadHighlighter())],
  beforeEach: [
    seeded((queryClient) => seedSampleWorkspace(queryClient, doneWorkspace)),
    () => useWorkspaceCommands.setState({ landing: null, closing: null }),
  ],
});

async function askToClose(canvas: ReturnType<typeof within>, userEvent: UserEventObject) {
  await userEvent.click(await cornerMore(canvas));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Close…" }));
  const dialog = await screen.findByRole("dialog", { name: "Close without landing?" });
  // Faded in, so the accessibility check reads its colours whole.
  await waitFor(() => expect(dialog.getAnimations().length).toBe(0));
  return within(dialog);
}

/** The files that aren't committed are named, as they would be lost. */
export const WouldLoseChanges = meta.story({
  play: async ({ canvas, userEvent }) => {
    const dialog = await askToClose(canvas, userEvent);
    await expect(dialog.getByRole("alert")).toHaveTextContent(
      "2 files aren't committed, and would be lost: apps/server/src/fetch.test.ts, apps/server/src/fetch.ts.",
    );
    await expect(dialog.getByText("apps/server/src/fetch.ts")).toHaveClass("font-mono");
    await expect(dialog.getByRole("button", { name: "Discard and close" })).toBeEnabled();
    // Nothing is lost by the key that comes first.
    await waitFor(() => expect(dialog.getByRole("button", { name: "Keep it" })).toHaveFocus());
  },
});

/** Everything is committed: it asks, and warns of nothing. */
export const EverythingCommitted = meta.story({
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(gitStatusKey(doneWorkspace.id), {
      staged: [],
      unstaged: [],
      conflicted: [],
    }),
  ),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askToClose(canvas, userEvent);
    await expect(dialog.queryByRole("alert")).toBeNull();
    await expect(dialog.getByRole("button", { name: "Close Workspace" })).toBeEnabled();
    // The way back out returns to where it was asked from.
    await userEvent.keyboard("{Escape}");
    const more = await cornerMore(canvas);
    await waitFor(() => expect(more).toHaveFocus());
    await askToClose(canvas, userEvent);
  },
});

/** Started from a Task that Loom moved: closing puts that back, and the question says so. */
export const WithATask = meta.story({
  beforeEach: seeded((queryClient) =>
    seedSampleWorkspace(queryClient, { ...doneWorkspace, putsTaskBack: true }),
  ),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askToClose(canvas, userEvent);
    await expect(
      dialog.getByText(
        /its chat stays to read\. Its Task goes back to its earlier status, unless you or Claude changed it since\.$/,
      ),
    ).toBeVisible();
  },
});

/** Drafts in Code: they are in the browser alone, and go with the Worktree. They are named too. */
export const WouldLoseDrafts = meta.story({
  beforeEach: [
    seeded((queryClient) => {
      queryClient.setQueryData(gitStatusKey(doneWorkspace.id), {
        staged: [],
        unstaged: [],
        conflicted: [],
      });
      queryClient.setMutationDefaults(orpc.workspace.close.mutationKey(), {
        mutationFn: async (input: unknown) => {
          // The server still refuses when it finds changes that aren't committed.
          await expect(input).toEqual({ workspaceId: doneWorkspace.id });
          return { ...doneWorkspace, state: "closing" };
        },
      });
    }),
    () => {
      for (const path of ["README.md", "apps/server/src/fetch.ts"]) {
        useDrafts.getState().edit(draftKey(doneWorkspace.id, path), "Edited", null);
      }
      // Another Workspace's is no concern of this one.
      useDrafts.getState().edit(draftKey("other", "src/app.ts"), "Edited", null);
    },
  ],
  play: async ({ canvas, userEvent }) => {
    const dialog = await askToClose(canvas, userEvent);
    await expect(dialog.getByRole("alert")).toHaveTextContent(
      "2 files have edits that aren't saved, which would be lost: README.md, apps/server/src/fetch.ts.",
    );
    await userEvent.click(dialog.getByRole("button", { name: "Discard and close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Open again, for the picture.
    await askToClose(canvas, userEvent);
  },
});

/** Both: what isn't committed, and what isn't even saved. */
export const WouldLoseChangesAndADraft = meta.story({
  beforeEach: () =>
    useDrafts.getState().edit(draftKey(doneWorkspace.id, "README.md"), "Edited", null),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askToClose(canvas, userEvent);
    const [changes, drafts] = within(dialog.getByRole("alert")).getAllByText(/would be lost/);
    await expect(changes).toHaveTextContent(/^2 files aren't committed/);
    await expect(drafts).toHaveTextContent(
      "1 file has edits that aren't saved, which would be lost: README.md.",
    );
  },
});

/** Claude still works: closing stops it, and the question says so. */
export const WhileClaudeWorks = meta.story({
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions) =>
      sessions?.map((session) =>
        session.id === doneWorkspace.sessionId ? { ...session, state: "working" } : session,
      ),
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    const dialog = await askToClose(canvas, userEvent);
    await expect(
      dialog.getByText(/^Claude will be stopped\. The Worktree of .* will be/),
    ).toBeVisible();
  },
});

export const OnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    const dialog = await askToClose(canvas, userEvent);
    await expect(dialog.getByRole("button", { name: "Discard and close" })).toBeVisible();
  },
});

/** In German on a phone: what goes, and both buttons whole. */
export const InGermanOnAPhone = meta.story({
  globals: { language: "de-DE", viewport: { value: "phone" } },
  beforeEach: () =>
    useDrafts.getState().edit(draftKey(doneWorkspace.id, "README.md"), "Edited", null),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /^Mehr für/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Schließen …" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Schließen, ohne zu übernehmen?",
    });
    await waitFor(() => expect(dialog.getAnimations().length).toBe(0));
    const [changes, drafts] = within(within(dialog).getByRole("alert")).getAllByText(/verloren/);
    await expect(changes).toHaveTextContent(/^2 Dateien sind nicht committet/);
    await expect(drafts).toHaveTextContent(
      "1 Datei hat ungespeicherte Änderungen, die verloren wären: README.md.",
    );
    await expect(
      within(dialog).getByRole("button", { name: "Verwerfen und schließen" }),
    ).toBeVisible();
  },
});
