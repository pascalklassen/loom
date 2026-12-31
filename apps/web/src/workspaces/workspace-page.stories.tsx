import type { Page as LoomPage, Project, TrashEntry, Workspace } from "@loom/contract";
import { useMemo, useState, type ReactNode } from "react";
import type { UserEventObject } from "storybook/test";
import { expect, screen, waitFor, within } from "storybook/test";
import { cornerMore, seeded } from "../../.storybook/app-at.ts";
import { pressEsc } from "../../.storybook/press-esc.ts";
import { openSteps } from "../../.storybook/open-steps.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleDoneChat, sampleStoppedChat, tell } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { loadHighlighter } from "../code/highlighter.ts";
import { draftKey, useDrafts } from "../files/drafts.ts";
import { wholeChangeKey } from "../git/git-query.ts";
import { pageIds, samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { TopBarEndContext } from "../shell/top-bar.tsx";
import { trashQuery } from "../trash/trash-query.ts";
import { useWorkspaceCommands } from "./workspace-commands.ts";
import { WorkspacePage } from "./workspace-page.tsx";
import {
  doneWorkspace,
  olderChat,
  sampleRun,
  sampleWorkspace,
  seedChange,
  seedSampleWorkspace,
  workingChat,
} from "./workspace-samples.ts";

const worktree = sampleWorkspace.worktree!;
const phone = { viewport: { value: "phone" } };
const lintError = `> pnpm run lint
apps/server/src/fetch.ts:6:11  error  'pause' is not defined  no-undef

✖ 1 problem (1 error, 0 warnings)
 ELIFECYCLE  Command failed with exit code 1.
`;
const landed: NonNullable<Workspace["landing"]> = {
  route: "pr",
  commit: "4d0af7b1c2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7",
  prUrl: "https://github.com/example/shop/pull/12",
  checkOverride: null,
  at: 1,
  note: null,
};

/** The Workspace as the story needs it; without `sessionId`, its chat is at work. */
const holds = (
  change: () => Partial<Workspace>,
  printed: { setup?: string; check?: string } = {},
) => seeded((queryClient) => seedSampleWorkspace(queryClient, change(), printed));

/** The Workspace whose chat is done, with two files changed. */
const done = (more: () => Partial<Workspace> = () => ({}), printed?: { check?: string }) =>
  holds(
    () => ({ title: doneWorkspace.title, sessionId: doneWorkspace.sessionId, ...more() }),
    printed,
  );

/** The page under a top bar's end, which holds its "…". */
function Page({ children }: { children: ReactNode }) {
  const [end, setEnd] = useState<HTMLElement | null>(null);
  const [corner, setCorner] = useState<HTMLElement | null>(null);
  const ends = useMemo(() => ({ end, corner }), [end, corner]);
  return (
    <TopBarEndContext value={ends}>
      <div className="flex h-svh flex-col">
        <header className="flex min-h-11.5 items-center justify-end gap-1 px-2">
          <div ref={setEnd} className="flex items-center gap-1" />
          <div ref={setCorner} className="flex items-center gap-1" />
        </header>
        <main className="min-h-0 flex-1">{children}</main>
      </div>
    </TopBarEndContext>
  );
}

const meta = preview.meta({
  component: WorkspacePage,
  parameters: { layout: "fullscreen" },
  loaders: [async () => void (await loadHighlighter())],
  decorators: [
    (Story) => (
      <Page>
        <Story />
      </Page>
    ),
  ],
  args: { projectId: "loom", workspaceId: sampleWorkspace.id },
  beforeEach: [
    holds(() => ({})),
    () => useWorkspaceCommands.setState({ landing: null, closing: null }),
  ],
});

type Canvas = ReturnType<typeof within>;
const findBar = async (canvas: Canvas) =>
  within(await canvas.findByRole("region", { name: "Changes so far" }));

/** A file's diff, drawn in the shadow root of @pierre/diffs. */
const diffShows = (bar: Canvas, code: string) =>
  waitFor(() =>
    expect(
      bar.getByRole("region", { name: /^Changes in/ }).querySelector("diffs-container")?.shadowRoot
        ?.textContent,
    ).toContain(code),
  );

/** The dialog, once it has faded in, so the accessibility check reads its colours whole. */
async function findDialog(name: string) {
  const dialog = await screen.findByRole("dialog", { name });
  await waitFor(() => expect(dialog.getAnimations().length).toBe(0));
  return within(dialog);
}

async function openLand(canvas: Canvas, userEvent: UserEventObject) {
  await userEvent.click((await findBar(canvas)).getByRole("button", { name: "Land" }));
  return findDialog("Land on main");
}

/**
 * Claude at work: its Transcript streams under the Workspace's title, the bar
 * counts what it changed so far, and Land waits until it is done.
 */
export const Working = meta.story({
  play: async ({ canvas, userEvent }) => {
    await expect(
      await canvas.findByRole("heading", { name: sampleWorkspace.title, level: 1 }),
    ).toBeVisible();
    await expect(canvas.getByTestId("workspace-state")).toHaveTextContent("Working");
    await expect(canvas.queryByRole("status", { name: "Another chat is working" })).toBeNull();
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    await expect(transcript).toHaveTextContent("Counting the routes");
    await expect(canvas.getByRole("button", { name: "Stop" })).toBeEnabled();
    const land = (await findBar(canvas)).getByRole("button", { name: "Land" });
    await expect(land).toBeDisabled();
    await expect(land).toHaveAccessibleDescription("Landing waits until Claude is done.");
    await expect(canvas.getByText("Landing waits until Claude is done.")).toBeVisible();
    // The edit's file is named relative to the Worktree, and opens in Code.
    await openSteps(canvas, userEvent);
    await userEvent.click(canvas.getByRole("button", { name: /^Edited composer\.tsx/ }));
    await expect(await canvas.findByRole("button", { name: "Open file" })).toHaveAttribute(
      "title",
      "Open apps/web/src/chats/composer.tsx in Code",
    );
  },
});

/** Nothing changed yet: the message box has no bar. */
export const NothingChangedYet = meta.story({
  beforeEach: seeded((queryClient) => {
    const undo = seedSampleWorkspace(queryClient);
    seedChange(queryClient, sampleWorkspace.id, []);
    return undo;
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(canvas.queryByRole("region", { name: "Changes so far" })).toBeNull();
  },
});

/** The Workspace as `more` has it, with nothing changed: its one chat only answered a question. */
const unchanged = (more: () => Partial<Workspace>) =>
  seeded((queryClient) => {
    const undo = seedSampleWorkspace(queryClient, {
      title: olderChat.title,
      sessionId: olderChat.id,
      ...more(),
    });
    queryClient.setQueryData(sessionsQuery.queryKey, [olderChat]);
    seedChange(queryClient, sampleWorkspace.id, []);
    return undo;
  });

/** Nothing changed, but a Check runs: the bar shows for it, without Land. */
export const CheckRunningWithoutChanges = meta.story({
  beforeEach: unchanged(() => ({ check: sampleRun("check", "running") })),
  play: async ({ canvas }) => {
    const bar = await findBar(canvas);
    await expect(bar.getByText("No changes")).toBeVisible();
    await expect(bar.getByTestId("check-state")).toHaveTextContent("Checking…");
    await expect(bar.getByRole("button", { name: "Stop the check" })).toBeEnabled();
    await expect(bar.queryByRole("button", { name: "Land" })).toBeNull();
  },
});

/** Nothing changed, and the Check failed: what it printed is open, as with changes. */
export const CheckFailedWithoutChanges = meta.story({
  beforeEach: unchanged(() => ({ check: sampleRun("check", "failed", lintError) })),
  play: async ({ canvas }) => {
    const bar = await findBar(canvas);
    await expect(bar.getByText("No changes")).toBeVisible();
    await expect(bar.getByRole("region", { name: "Check output" })).toHaveTextContent(
      /'pause' is not defined/,
    );
    await expect(bar.getByRole("button", { name: "Run again" })).toBeEnabled();
  },
});

/** Nothing changed, and the Check was stopped. */
export const CheckStoppedWithoutChanges = meta.story({
  beforeEach: unchanged(() => ({ check: sampleRun("check", "stopped") })),
  play: async ({ canvas }) => {
    const bar = await findBar(canvas);
    await expect(bar.getByRole("button", { name: "Check stopped" })).toBeVisible();
  },
});

/** Nothing changed, and the Check passed: there is nothing to land and nothing to say, so no bar. */
export const CheckGreenWithoutChanges = meta.story({
  beforeEach: unchanged(() => ({ check: sampleRun("check", "passed") })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Idle");
    await expect(await canvas.findByRole("textbox", { name: "Message" })).toBeVisible();
    await expect(canvas.queryByRole("region", { name: "Changes so far" })).toBeNull();
  },
});

/** Claude is done and changed two files: they can be read, checked and landed. */
export const TwoFilesChanged = meta.story({
  beforeEach: done(),
  play: async ({ canvas }) => {
    const bar = await findBar(canvas);
    const files = bar.getByRole("button", { name: /2 files changed/ });
    await expect(files).toHaveAttribute("aria-expanded", "false");
    await expect(files).toHaveTextContent("+10");
    await expect(files).toHaveTextContent("−1");
    await expect(bar.getByRole("button", { name: "Run check" })).toBeEnabled();
    await expect(bar.getByRole("button", { name: "Land" })).toBeEnabled();
  },
});

/** The bar opens upwards to its files, each folding its diff open. Esc closes it. */
export const TheBarOpen = meta.story({
  beforeEach: done(),
  play: async ({ canvas, userEvent }) => {
    const bar = await findBar(canvas);
    const toggle = bar.getByRole("button", { name: /2 files changed/ });
    await userEvent.click(toggle);
    const list = bar.getByRole("list", { name: "Changed files" });
    await expect(list.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      toggle.getBoundingClientRect().top,
    );
    await userEvent.keyboard("{Escape}");
    await expect(bar.queryByRole("list", { name: "Changed files" })).toBeNull();
    await expect(toggle).toHaveFocus();
    // Also when the focus is inside.
    await userEvent.click(toggle);
    await userEvent.click(bar.getByRole("button", { name: /fetch\.ts/ }));
    await diffShows(bar, "tries - 1");
    await userEvent.keyboard("{Escape}");
    await expect(toggle).toHaveFocus();
    await userEvent.click(toggle);
    await userEvent.click(bar.getByRole("button", { name: /fetch\.ts/ }));
    await diffShows(bar, "tries - 1");
    await expect(bar.getByRole("button", { name: "Open file" })).toBeVisible();
  },
});

/** Esc in the message box closes the bar as well. */
export const ClosingTheBarFromTheMessageBox = meta.story({
  beforeEach: done(),
  play: async ({ canvas, userEvent }) => {
    const bar = await findBar(canvas);
    await userEvent.click(bar.getByRole("button", { name: /2 files changed/ }));
    const words = await canvas.findByRole("textbox", { name: "Message" });
    await userEvent.click(words);
    await expect(bar.getByRole("list", { name: "Changed files" })).toBeVisible();
    await pressEsc();
    await waitFor(() => expect(bar.queryByRole("list", { name: "Changed files" })).toBeNull());
    await expect(words).toHaveFocus();
  },
});

/** The Project has no check command: the bar shows no Check. */
export const WithoutACheckCommand = meta.story({
  beforeEach: seeded((queryClient) => {
    const undo = seedSampleWorkspace(queryClient, doneWorkspace);
    queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (projects) =>
      projects?.map((project) => ({ ...project, checkCommand: null })),
    );
    return undo;
  }),
  play: async ({ canvas }) => {
    const bar = await findBar(canvas);
    await expect(bar.getByRole("button", { name: "Land" })).toBeEnabled();
    await expect(bar.queryByRole("button", { name: /check/i })).toBeNull();
  },
});

/** The Check runs: it can be stopped, what it prints can be read, and Land waits for it. */
export const CheckRunning = meta.story({
  beforeEach: done(() => ({ check: sampleRun("check", "running") }), {
    check: "> pnpm run lint\n",
  }),
  play: async ({ canvas, userEvent }) => {
    const bar = await findBar(canvas);
    await expect(bar.getByTestId("check-state")).toHaveTextContent("Checking…");
    await expect(bar.getByRole("button", { name: "Stop the check" })).toBeEnabled();
    await expect(bar.getByRole("button", { name: "Land" })).toHaveAccessibleDescription(
      "Landing waits until the check finishes.",
    );
    await userEvent.click(bar.getByRole("button", { name: "Checking…" }));
    await expect(bar.getByRole("region", { name: "Check output" })).toHaveTextContent(
      "pnpm run lint",
    );
  },
});

/** The Check is green: the Workspace is ready to land. */
export const CheckGreen = meta.story({
  beforeEach: done(() => ({
    check: sampleRun("check", "passed", "> pnpm run lint\nAll files pass.\n"),
  })),
  play: async ({ canvas, userEvent }) => {
    const bar = await findBar(canvas);
    await expect(canvas.getByTestId("workspace-state")).toHaveTextContent("Ready to land");
    await expect(bar.getByTestId("check-state")).toHaveTextContent("Check passed");
    await expect(bar.getByRole("button", { name: "Land" })).toBeEnabled();
    // How it went, and running it again, are behind its words.
    await expect(bar.queryByRole("button", { name: "Run again" })).toBeNull();
    await userEvent.click(bar.getByRole("button", { name: "Check passed" }));
    await expect(bar.getByRole("button", { name: "Run again" })).toBeEnabled();
    await expect(bar.queryByRole("button", { name: "Send to Claude" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect(bar.queryByRole("button", { name: "Run again" })).toBeNull();
  },
});

/** The Check failed: its output is folded open, to send to Claude or to run it again. */
export const CheckFailed = meta.story({
  beforeEach: done(() => ({ check: sampleRun("check", "failed", lintError) })),
  play: async ({ canvas }) => {
    const bar = await findBar(canvas);
    await expect(bar.getByTestId("check-state")).toHaveTextContent("Check failed");
    await expect(bar.getByText("failed with exit code 1")).toBeVisible();
    await expect(bar.getByRole("region", { name: "Check output" })).toHaveTextContent(
      /'pause' is not defined/,
    );
    await expect(bar.getByRole("button", { name: "Send to Claude" })).toBeEnabled();
    await expect(bar.getByRole("button", { name: "Run again" })).toBeEnabled();
    // It still lands, with a reason.
    await expect(bar.getByRole("button", { name: "Land" })).toBeEnabled();
  },
});

/** Once folded away, a failed Check's output stays away, and its words open it again. */
export const CheckFailedFoldedAway = meta.story({
  beforeEach: done(() => ({ check: sampleRun("check", "failed", lintError) })),
  play: async ({ canvas, userEvent }) => {
    const bar = await findBar(canvas);
    const words = bar.getByRole("button", { name: "Check failed" });
    await expect(words).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Escape}");
    await expect(words).toHaveAttribute("aria-expanded", "false");
    await expect(bar.queryByRole("region", { name: "Check output" })).toBeNull();
  },
});

/** A further chat works after the Check failed: sending the output waits for it, and says so. */
export const CheckFailedWhileAnotherChatWorks = meta.story({
  beforeEach: holds(() => ({
    sessionId: olderChat.id,
    check: sampleRun("check", "failed", lintError),
  })),
  play: async ({ canvas }) => {
    const send = (await findBar(canvas)).getByRole("button", { name: "Send to Claude" });
    await expect(send).toBeDisabled();
    await expect(send).toHaveAccessibleDescription(
      "Sending waits until the other chat's turn ends.",
    );
  },
});

/** A stopped Check says so, and doesn't open by itself. */
export const CheckStopped = meta.story({
  beforeEach: done(() => ({ check: sampleRun("check", "stopped", "> pnpm run lint\n") })),
  play: async ({ canvas, userEvent }) => {
    const bar = await findBar(canvas);
    await expect(bar.queryByRole("region", { name: "Check output" })).toBeNull();
    await userEvent.click(bar.getByRole("button", { name: "Check stopped" }));
    await expect(bar.getByRole("button", { name: "Run again" })).toBeEnabled();
  },
});

/** Landing with a green Check asks for the title and the way: here, or through a PR. */
export const LandDialogWithAGreenCheck = meta.story({
  beforeEach: done(() => ({ check: sampleRun("check", "passed") })),
  play: async ({ canvas, userEvent }) => {
    const dialog = await openLand(canvas, userEvent);
    await expect(dialog.getByRole("textbox", { name: "Commit title" })).toHaveValue(
      doneWorkspace.title,
    );
    await expect(dialog.queryByRole("textbox", { name: /without a green check/ })).toBeNull();
    const here = dialog.getByRole("radio", { name: "Merge here" });
    const pr = dialog.getByRole("radio", { name: "Through a pull request" });
    await expect(here).toBeChecked();
    for (const name of dialog.getAllByText("main")) await expect(name).toHaveClass("font-mono");
    await expect(here).toHaveAccessibleDescription(
      "Commits to main on this machine. Nothing is pushed.",
    );
    // The kit's radios, not the browser's.
    await expect(pr).toHaveAttribute("data-slot", "radio-group-item");
    await userEvent.click(dialog.getByText("Through a pull request"));
    await expect(pr).toBeChecked();
    await expect(dialog.getByRole("button", { name: "Open and merge the PR" })).toBeEnabled();
    await userEvent.click(dialog.getByText("Merge here"));
    await expect(dialog.getByRole("button", { name: "Land on main" })).toBeEnabled();
  },
});

/** Without a green Check it still lands, once the person says why. */
export const LandDialogWithoutAGreenCheck = meta.story({
  beforeEach: done(),
  play: async ({ canvas, userEvent }) => {
    const dialog = await openLand(canvas, userEvent);
    const land = dialog.getByRole("button", { name: "Land on main" });
    await expect(land).toBeDisabled();
    await userEvent.type(
      dialog.getByRole("textbox", { name: "Why land without a green check" }),
      "Only the docs changed.",
    );
    await expect(land).toBeEnabled();
  },
});

/** With a Draft in Code, landing says which file's edits don't land and go with the Worktree. */
export const LandDialogWithADraft = meta.story({
  beforeEach: [
    done(() => ({ check: sampleRun("check", "passed") })),
    () =>
      useDrafts
        .getState()
        .edit(draftKey(sampleWorkspace.id, "apps/server/src/fetch.ts"), "Edited", null),
  ],
  play: async ({ canvas, userEvent }) => {
    const dialog = await openLand(canvas, userEvent);
    await expect(dialog.getByRole("alert")).toHaveTextContent(
      "1 file has edits that aren't saved, which don't land and would be lost: apps/server/src/fetch.ts.",
    );
    await expect(dialog.getByRole("button", { name: "Land on main" })).toBeEnabled();
  },
});

/** A PR's Workspace lands only by merging its PR: there is no way to choose. */
export const LandDialogForAPullRequest = meta.story({
  beforeEach: done(() => ({
    check: sampleRun("check", "passed"),
    source: {
      kind: "pr",
      number: 14,
      title: "Fix the login redirect",
      url: "https://github.com/pascalklassen/loom-reimagined/pull/14",
    },
  })),
  play: async ({ canvas, userEvent }) => {
    const dialog = await openLand(canvas, userEvent);
    await expect(dialog.getByText(/Squash-merges PR #14 on GitHub/)).toBeVisible();
    await expect(dialog.queryByRole("radio")).toBeNull();
    await expect(dialog.getByRole("button", { name: "Merge PR #14" })).toBeEnabled();
  },
});

/** It is landing: everything waits, and the bar says for what. */
export const Landing = meta.story({
  beforeEach: done(() => ({ state: "landing", check: sampleRun("check", "passed") })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Landing");
    const land = (await findBar(canvas)).getByRole("button", { name: "Land" });
    await expect(land).toBeDisabled();
    await expect(land).toHaveAccessibleDescription("Landing on main…");
    await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled();
    // Said once, on the bar.
    await expect(canvas.queryByText(/^Sending waits/)).toBeNull();
  },
});

/** Opened while it lands, when its change can't be read: the bar still says for what all waits. */
export const LandingWithoutItsChange = meta.story({
  beforeEach: seeded((queryClient) => {
    const { title, sessionId } = doneWorkspace;
    const undo = seedSampleWorkspace(queryClient, { title, sessionId, state: "landing" });
    queryClient.removeQueries({ queryKey: wholeChangeKey(sampleWorkspace.id) });
    return undo;
  }),
  play: async ({ canvas }) => {
    await expect((await findBar(canvas)).getByText("Landing on main…")).toBeVisible();
    await expect(canvas.queryByText(/^Sending waits/)).toBeNull();
  },
});

/** Its chat has all the room, and "Full width" in its "…" gives it one column. */
export const InOneColumn = meta.story({
  beforeEach: done(),
  globals: { viewport: { value: "wide" } },
  play: async ({ canvas, userEvent }) => {
    const box = await canvas.findByRole("form", { name: "Send a message" });
    const width = () => box.getBoundingClientRect().width;
    await expect(width()).toBeGreaterThan(43 * 16);
    await userEvent.click(await cornerMore(canvas));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Full width Now" }));
    await waitFor(() => expect(width()).toBe(43 * 16));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  },
});

/** The Worktree is being made: nothing can be done yet, and the menu says why. */
export const Creating = meta.story({
  beforeEach: holds(() => ({ state: "creating", worktree: null, sessionId: null })),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText(/^Making the Worktree from/)).toBeVisible();
    await userEvent.click(await cornerMore(canvas));
    await expect(await screen.findByRole("menuitem", { name: /^Close…/ })).toHaveTextContent(
      "Closing waits while the Workspace is busy.",
    );
  },
});

/** Before its first chat starts: the setup command's output, as it comes. */
export const SettingUp = meta.story({
  beforeEach: holds(
    () => ({
      state: "setting-up",
      sessionId: null,
      firstMessageWaits: true,
      setup: sampleRun("setup", "running"),
      worktree: { ...worktree, notes: ["Copied .env into the Worktree."] },
    }),
    { setup: "Installing dependencies…\n" },
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Running setup");
    const card = within(canvas.getByRole("region", { name: "Workspace" }));
    await expect(card.getByText("Setup is running")).toBeVisible();
    await expect(
      card.getByText("Claude starts on your first message once it is done."),
    ).toBeVisible();
    await expect(card.getByLabelText("Setup output")).toHaveTextContent(/Installing/);
  },
});

/** Setup of a Workspace made without a first message: no agent starts after it. */
export const SettingUpWithoutAFirstMessage = meta.story({
  beforeEach: holds(() => ({ state: "setting-up", sessionId: null })),
  play: async ({ canvas }) => {
    const card = within(await canvas.findByRole("region", { name: "Workspace" }));
    await expect(card.getByText(/^No agent starts by itself/)).toBeVisible();
  },
});

/** Setup failed: run it again, or start anyway. */
export const SetupFailed = meta.story({
  beforeEach: holds(() => ({
    state: "setup-failed",
    sessionId: null,
    setup: sampleRun("setup", "failed", "ERR_PNPM_FETCH_404 Not Found\n"),
    lastError: "Setup failed with exit code 1.",
  })),
  play: async ({ canvas }) => {
    const card = within(await canvas.findByRole("region", { name: "Workspace" }));
    await expect(card.getByRole("alert")).toHaveTextContent("Setup failed with exit code 1.");
    await expect(card.getByLabelText("Setup output")).toHaveTextContent(/ERR_PNPM_FETCH_404/);
    await expect(card.getByRole("button", { name: "Run the setup again" })).toBeEnabled();
    await expect(card.getByRole("button", { name: "Start anyway" })).toBeEnabled();
  },
});

/** Made without a first message: no agent works in it yet, and the message box has the focus. */
export const NoAgentYet = meta.story({
  beforeEach: seeded((queryClient) => {
    const undo = seedSampleWorkspace(queryClient, { sessionId: null });
    seedChange(queryClient, sampleWorkspace.id, []);
    return undo;
  }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No agent works here yet/)).toBeVisible();
    await expect(canvas.getByRole("textbox", { name: "Message" })).toHaveFocus();
  },
});

/** The Worktree's removal failed: the card says why and closes it again. */
export const CloseFailed = meta.story({
  beforeEach: done(() => ({
    state: "close-failed",
    lastError: `Loom couldn't remove ${worktree.path}: it is in use.`,
  })),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText(/couldn't remove/)).toBeVisible();
    await expect(canvas.queryByRole("region", { name: "Changes so far" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Close again…" }));
    await findDialog("Close without landing?");
  },
});

const plan = samplePage(pageIds.plan, "Keep the counts while a chat runs", 20, { icon: "🧮" });

/** The Workspace started from a Page, which the list of Pages has, or the Trash, or neither. */
const fromAPage = ({ pages = [], trash = [] }: { pages?: LoomPage[]; trash?: TrashEntry[] }) =>
  seeded((queryClient) => {
    queryClient.setQueryData(pagesQuery.queryKey, pages);
    queryClient.setQueryData(trashQuery.queryKey, trash);
    return seedSampleWorkspace(queryClient, { source: { kind: "page", pageId: plan.id } });
  });
const planGone: TrashEntry = {
  kind: "page",
  id: plan.id,
  at: 1,
  by: { kind: "person" },
  pages: [plan],
};
const chipOf = (canvas: Canvas) => canvas.findByRole("link", { name: /^Started from/ });

/** Beside the title, the Page it was started from, which opens. */
export const FromAPage = meta.story({
  beforeEach: fromAPage({ pages: [plan] }),
  play: async ({ canvas }) => {
    const chip = await chipOf(canvas);
    await expect(chip).toHaveAccessibleName("Started from Keep the counts while a chat runs");
    await expect(chip).toHaveTextContent("🧮");
    await expect(chip).toHaveAttribute("href", `/pages/${plan.id}`);
  },
});

/** The Page is in the Trash: the Workspace carries on, and the chip says so and leads to the way back. */
export const FromADeletedPage = meta.story({
  beforeEach: fromAPage({ trash: [planGone] }),
  play: async ({ canvas }) => {
    const chip = await chipOf(canvas);
    await expect(chip).toHaveAccessibleName(
      "Started from Keep the counts while a chat runs deleted",
    );
    await expect(chip).toHaveAttribute("href", `/pages/${plan.id}`);
    await expect(canvas.getByTestId("workspace-state")).toHaveTextContent("Working");
  },
});

/** Deleted for good, its name went with it. */
export const FromAPageThatIsGone = meta.story({
  beforeEach: fromAPage({}),
  play: async ({ canvas }) => {
    await expect(await chipOf(canvas)).toHaveAccessibleName("Started from Deleted Page");
  },
});

/** On a phone the chip has a line of its own under the title. */
export const FromAPageOnAPhone = meta.story({
  beforeEach: fromAPage({ pages: [plan] }),
  globals: phone,
  play: async ({ canvas }) => {
    const chip = await chipOf(canvas);
    const title = canvas.getByRole("heading", { level: 1 });
    await expect(chip.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      title.getBoundingClientRect().bottom,
    );
  },
});

/** The same, with its chat done, so that a message can be written. */
const doneFromAPage = seeded((queryClient) => {
  queryClient.setQueryData(pagesQuery.queryKey, [plan]);
  return seedSampleWorkspace(queryClient, {
    title: doneWorkspace.title,
    sessionId: doneWorkspace.sessionId,
    source: { kind: "page", pageId: plan.id },
  });
});
const sayItChanged = (canvas: Canvas) =>
  waitFor(async () => {
    tell(sampleDoneChat.session, { session: { ...sampleDoneChat.session, sourceChanged: true } });
    await expect(canvas.getByText(/Claude gets the changes/)).toBeVisible();
  });

/** The Page was changed after Claude read it: a quiet line over the message box, and nothing to do. */
export const SourceChanged = meta.story({
  beforeEach: doneFromAPage,
  play: async ({ canvas }) => {
    await canvas.findByRole("log", { name: "Transcript" });
    await sayItChanged(canvas);
    const line = canvas.getByText(/Claude gets the changes/);
    await expect(line).toHaveTextContent(
      "Keep the counts while a chat runs changed. Claude gets the changes with your next message.",
    );
    await expect(within(line).getByRole("link")).toHaveAttribute("href", `/pages/${plan.id}`);
    await expect(canvas.getByRole("textbox", { name: "Message" })).toBeEnabled();
  },
});

export const SourceChangedOnAPhone = meta.story({
  ...SourceChanged.input,
  globals: phone,
});

/** The message brought what was changed: it says so under its words, and the line is gone. */
export const SourceChangesSent = meta.story({
  beforeEach: doneFromAPage,
  play: async ({ canvas }) => {
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    await sayItChanged(canvas);
    tell(
      sampleDoneChat.session,
      {
        type: "user-message",
        text: "Go on with the next part.",
        sourceChanged: { pageId: plan.id, title: plan.title },
      },
      { session: sampleDoneChat.session },
    );
    const brought = await within(transcript).findByText("What changed in");
    await expect(within(brought.parentElement!).getByRole("link")).toHaveAttribute(
      "href",
      `/pages/${plan.id}`,
    );
    await waitFor(() => expect(canvas.queryByText(/Claude gets the changes/)).toBeNull());
  },
});

/** Landed: its chat stays, to read only. */
export const Landed = meta.story({
  beforeEach: done(() => ({
    state: "closed",
    worktree: { ...worktree, branchKept: false },
    landing: landed,
  })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Landed");
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toBeVisible();
    await expect(canvas.getByText(/^Landed on/)).toHaveTextContent(
      "Landed on main as 4d0af7b through https://github.com/example/shop/pull/12.",
    );
    await expect(canvas.getByText("main")).toHaveClass("font-mono");
    await expect(canvas.queryByRole("textbox", { name: "Message" })).toBeNull();
    await expect(canvas.queryByRole("region", { name: "Changes so far" })).toBeNull();
  },
});

/** Closed without landing: its chat can still be read, and its branch is kept. */
export const Closed = meta.story({
  beforeEach: holds(() => ({
    state: "closed",
    sessionId: sampleStoppedChat.session.id,
    worktree: { ...worktree, branchKept: true },
  })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Closed");
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    // Closing stopped Claude: nothing runs any more.
    await expect(
      await within(transcript).findByRole("button", { name: /Was running pnpm exec vitest/ }),
    ).toBeVisible();
    await expect(within(transcript).queryByRole("button", { name: /^Running/ })).toBeNull();
    await expect(canvas.getByText("Closed without landing.")).toBeVisible();
    await expect(canvas.getByText(/^The branch/)).toHaveTextContent(/is kept\.$/);
    await expect(canvas.queryByRole("textbox", { name: "Message" })).toBeNull();
    await expect(canvas.queryByRole("heading", { name: workingChat.title, level: 1 })).toBeNull();
  },
});

/** The Worktree couldn't be made: the Workspace couldn't start, the card says why, and nothing is left to do. */
export const CouldNotBeMade = meta.story({
  beforeEach: holds(() => ({
    state: "failed",
    worktree: null,
    sessionId: null,
    lastError: "Loom couldn't create the Worktree: the base branch `main` doesn't exist.",
  })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Couldn't start");
    await expect(canvas.getByText("The Workspace couldn't start")).toBeVisible();
    await expect(canvas.getByText(/^Loom couldn't create/)).toHaveTextContent(
      "the base branch main doesn't exist.",
    );
    await expect(canvas.queryByRole("textbox", { name: "Message" })).toBeNull();
  },
});

/** On a phone, with a green Check. */
export const OnAPhone = meta.story({
  globals: phone,
  beforeEach: done(() => ({ check: sampleRun("check", "passed") })),
  play: async ({ canvas }) => {
    await expect((await findBar(canvas)).getByRole("button", { name: "Land" })).toBeVisible();
  },
});

/** On a phone, the bar opened to a file's diff. */
export const TheBarOpenOnAPhone = meta.story({
  globals: phone,
  beforeEach: done(),
  play: async ({ canvas, userEvent }) => {
    const bar = await findBar(canvas);
    await userEvent.click(bar.getByRole("button", { name: /2 files changed/ }));
    await userEvent.click(bar.getByRole("button", { name: /fetch\.ts/ }));
    await diffShows(bar, "tries - 1");
  },
});

/** On a phone, a Check that failed. */
export const CheckFailedOnAPhone = meta.story({
  globals: phone,
  beforeEach: done(() => ({ check: sampleRun("check", "failed", lintError) })),
  play: async ({ canvas }) => {
    await expect(
      (await findBar(canvas)).getByRole("button", { name: "Send to Claude" }),
    ).toBeVisible();
  },
});

/** On a phone, the Check runs while Claude is done. */
export const CheckRunningOnAPhone = meta.story({
  globals: phone,
  beforeEach: done(() => ({ check: sampleRun("check", "running") })),
  play: async ({ canvas }) => {
    await expect(
      (await findBar(canvas)).getByRole("button", { name: "Stop the check" }),
    ).toBeVisible();
  },
});

const german = { language: "de-DE" };

/** In German, a failed Check open over the bar. */
export const CheckFailedInGerman = meta.story({
  globals: german,
  beforeEach: done(() => ({ check: sampleRun("check", "failed", lintError) })),
  play: async ({ canvas }) => {
    const bar = within(await canvas.findByRole("region", { name: "Bisherige Änderungen" }));
    await expect(bar.getByRole("button", { name: "Check fehlgeschlagen" })).toBeVisible();
    await expect(bar.getByText("fehlgeschlagen mit Exit-Code 1")).toBeVisible();
    await expect(bar.getByRole("button", { name: "An Claude senden" })).toBeEnabled();
    await expect(bar.getByRole("button", { name: "Übernehmen" })).toBeEnabled();
  },
});

/** In German on a phone, where the bar has the least room for the last word of a Check. */
export const CheckFailedInGermanOnAPhone = meta.story({
  globals: { ...german, ...phone },
  beforeEach: done(() => ({ check: sampleRun("check", "failed", lintError) })),
  play: async ({ canvas, canvasElement }) => {
    const bar = within(await canvas.findByRole("region", { name: "Bisherige Änderungen" }));
    await expect(bar.getByRole("button", { name: /2 Dateien geändert/ })).toBeVisible();
    await expect(bar.getByRole("button", { name: "Übernehmen" })).toBeVisible();
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});

/** In German on a phone, before a Check ran. */
export const TwoFilesChangedInGermanOnAPhone = meta.story({
  globals: { ...german, ...phone },
  beforeEach: done(),
  play: async ({ canvas }) => {
    const bar = within(await canvas.findByRole("region", { name: "Bisherige Änderungen" }));
    await expect(bar.getByRole("button", { name: "Check starten" })).toBeEnabled();
  },
});

/** In German, landing without a green Check and with a Draft: the dialog at its longest. */
export const LandDialogInGerman = meta.story({
  globals: german,
  beforeEach: [
    done(),
    () =>
      useDrafts
        .getState()
        .edit(draftKey(sampleWorkspace.id, "apps/server/src/fetch.ts"), "Edited", null),
  ],
  play: async ({ canvas, userEvent }) => {
    const bar = within(await canvas.findByRole("region", { name: "Bisherige Änderungen" }));
    await userEvent.click(bar.getByRole("button", { name: "Übernehmen" }));
    const dialog = await findDialog("In main übernehmen");
    await expect(dialog.getByRole("alert")).toHaveTextContent(
      "1 Datei hat ungespeicherte Änderungen, die nicht übernommen werden und verloren wären: apps/server/src/fetch.ts.",
    );
    await expect(dialog.getByRole("radio", { name: "Hier mergen" })).toHaveAccessibleDescription(
      "Committet auf diesem Rechner in main. Nichts wird gepusht.",
    );
    await expect(dialog.getByRole("button", { name: "In main übernehmen" })).toBeDisabled();
  },
});

/** In German, a setup that failed. */
export const SetupFailedInGerman = meta.story({
  globals: german,
  beforeEach: holds(() => ({
    state: "setup-failed",
    sessionId: null,
    setup: sampleRun("setup", "failed", "ERR_PNPM_FETCH_404 Not Found\n"),
    lastError: null,
  })),
  play: async ({ canvas }) => {
    const card = within(await canvas.findByRole("region", { name: "Workspace" }));
    await expect(card.getByRole("alert")).toHaveTextContent("Das Setup ist fehlgeschlagen.");
    await expect(card.getByRole("button", { name: "Setup erneut starten" })).toBeEnabled();
    await expect(card.getByRole("button", { name: "Trotzdem starten" })).toBeEnabled();
  },
});

/** In German, landed through a PR: three names stand where German has them. */
export const LandedInGerman = meta.story({
  globals: german,
  beforeEach: done(() => ({
    state: "closed",
    worktree: { ...worktree, branchKept: true },
    landing: landed,
  })),
  play: async ({ canvas }) => {
    await expect(await canvas.findByTestId("workspace-state")).toHaveTextContent("Übernommen");
    await expect(canvas.getByText(/^Als/)).toHaveTextContent(
      "Als 4d0af7b in main übernommen, über https://github.com/example/shop/pull/12.",
    );
    await expect(canvas.getByText(/^Der Branch/)).toHaveTextContent(
      `Der Branch ${worktree.branch} bleibt.`,
    );
  },
});
