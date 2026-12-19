import type { Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, waitFor } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions, sampleThreads, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { useComposerStore } from "../chats/composer-store.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { loadHighlighter } from "../code/highlighter.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { AgentPanel } from "./agent-panel.tsx";
import { nowhere, WorkbenchPlaceContext, type WorkbenchPlace } from "./place.ts";

const needsYou = sampleSessions[0] as Session;
/** The Workspace's current thread, mid-turn. */
const working = sampleThreads[0] as Session;
/** Its older thread, done. */
const older = sampleThreads[1] as Session;

/** A Workspace with two threads: the current one is mid-turn. */
const workspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make the thread view fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-reimagined",
    branch: "loom/make-the-thread-view-fit-a-phone",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: working.id,
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
};

/** The panel at a place, the size of the right area. */
function at(place: Partial<WorkbenchPlace>) {
  return {
    decorators: [
      (Story: () => ReactNode) => (
        <WorkbenchPlaceContext value={{ ...nowhere, ...place }}>
          <Story />
        </WorkbenchPlaceContext>
      ),
    ],
  };
}

const meta = preview.meta({
  component: AgentPanel,
  tags: ["ai-generated"],
  loaders: [async () => void (await loadHighlighter())],
  decorators: [
    (Story, context) => {
      const queryClient = context.loaded.queryClient as QueryClient;
      queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
      queryClient.setQueryData(sessionsQuery.queryKey, [...sampleThreads, ...sampleSessions]);
      return (
        <div className="flex h-[800px] w-[420px] flex-col overflow-hidden rounded-lg border">
          <Story />
        </div>
      );
    },
  ],
  beforeEach: () =>
    seedWorkspaceStream({ workspace, output: { setup: "", check: "" }, sessions: sampleThreads }),
});

/**
 * A Workspace's current thread at work: its Transcript streams under the
 * Workspace's header, and the Workspace shows it working.
 */
export const WorkingSession = meta.story({
  ...at({ projectId: "loom", workspaceId: workspace.id }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: workspace.title, level: 1 }),
    ).toBeVisible();
    await expect(canvas.getByRole("heading", { name: working.title, level: 2 })).toBeVisible();
    await expect(canvas.getByTestId("workspace-state")).toHaveTextContent("Working");
    await expect(canvas.queryByRole("status", { name: "Another thread is working" })).toBeNull();
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    await expect(transcript).toHaveTextContent("Counting the routes");
    await expect(canvas.getByRole("button", { name: "Stop" })).toBeEnabled();
    // The edit's file is named relative to the Worktree, and opens as a tab.
    await expect(
      canvas.getByRole("button", { name: "apps/web/src/chats/composer.tsx" }),
    ).toBeVisible();
  },
});

/** "Threads" lists the Workspace's threads, newest first, with their states. */
export const ThreadList = meta.story({
  ...at({ projectId: "loom", workspaceId: workspace.id }),
  play: async ({ canvas, userEvent }) => {
    const toggle = await canvas.findByRole("button", { name: "Threads" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    const threads = canvas.getByRole("list", { name: "Threads" });
    const links = threads.querySelectorAll("a");
    await expect([...links].map((link) => link.textContent)).toEqual([working.title, older.title]);
    await expect(threads).toHaveTextContent("Current · Working");
    await expect(threads).toHaveTextContent("Idle");
    // The thread showing is marked; the older one opens from its row.
    await expect(canvas.getByRole("link", { name: working.title })).toHaveAttribute("aria-current");
    await expect(canvas.getByRole("link", { name: older.title })).toBeVisible();
    await expect(canvas.queryByRole("log", { name: "Transcript" })).toBeNull();
    // Pressed again, it goes back to the thread.
    await userEvent.click(toggle);
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toBeVisible();
  },
});

/**
 * An older thread, which the URL names, reads as it was left. Its composer
 * holds sending while the current thread works in the Worktree, and offers
 * to stop that one.
 */
export const AnotherThreadWorking = meta.story({
  ...at({ projectId: "loom", workspaceId: workspace.id, threadId: older.id }),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByRole("heading", { name: older.title, level: 2 })).toBeVisible();
    await expect(await canvas.findByRole("log", { name: "Transcript" })).toHaveTextContent(
      "Three routes render a thread",
    );
    const refusal = canvas.getByRole("status", { name: "Another thread is working" });
    await expect(refusal).toHaveTextContent(
      `Another thread is working in this Worktree: ${working.title}`,
    );
    await expect(canvas.getByRole("link", { name: working.title })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Stop it" })).toBeEnabled();
    // The message can be written, but waits to be sent.
    await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Now the phone");
    await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled();
  },
});

/** "New thread" opens a composer for another Session in the same Worktree. */
export const NewThread = meta.story({
  ...at({ projectId: "loom", workspaceId: workspace.id }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "New thread" }));
    await expect(canvas.getByRole("heading", { name: "New thread", level: 2 })).toBeVisible();
    const form = canvas.getByRole("form", { name: "Start a thread" });
    await expect(form).toBeVisible();
    await waitFor(() => expect(canvas.getByRole("textbox", { name: "Message" })).toHaveFocus());
    // The current thread still works, so the new one can't start yet.
    await expect(canvas.getByRole("status", { name: "Another thread is working" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "New thread" })).toBeDisabled();
  },
});

/**
 * Before its first Session starts, a Workspace shows its setup: here, it failed,
 * and the panel offers to run it again or to start anyway. Land and Close are
 * in the Changes panel.
 */
export const SetupFailed = meta.story({
  ...at({ projectId: "loom", workspaceId: workspace.id }),
  beforeEach: () =>
    seedWorkspaceStream({
      workspace: {
        ...workspace,
        state: "setup-failed",
        sessionId: null,
        lastError: "Setup failed with exit code 1.",
      },
      output: { setup: "ERR_PNPM_FETCH_404 Not Found\n", check: "" },
      sessions: [],
    }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "Run setup again" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Start anyway" })).toBeEnabled();
    await expect(canvas.getByRole("alert")).toHaveTextContent("Setup failed with exit code 1.");
    await expect(canvas.getByLabelText("Setup output")).toHaveTextContent(/ERR_PNPM_FETCH_404/);
    await expect(canvas.queryByRole("button", { name: "Land" })).toBeNull();
  },
});

/**
 * A Workspace made without a first message: no agent works in it yet, and it
 * opens on the composer that starts its first thread.
 */
export const NoAgentYet = meta.story({
  ...at({ projectId: "loom", workspaceId: workspace.id }),
  beforeEach: () =>
    seedWorkspaceStream({
      workspace: { ...workspace, sessionId: null },
      output: { setup: "", check: "" },
      sessions: [],
    }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No agent works here yet/)).toBeVisible();
    await expect(canvas.getByRole("textbox", { name: "Message" })).toHaveFocus();
  },
});

/**
 * A Chat waits on the person: its open Waiting point is answered from a card
 * pinned above the composer, outside the scrolling Transcript.
 */
export const WaitingPoint = meta.story({
  ...at({ projectId: "loom", threadId: needsYou.id }),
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
    await expect(canvas.getByRole("link", { name: "All threads" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "New thread" })).toBeVisible();
  },
});

/** A Project with no Chats yet: the composer starts its first thread. */
export const EmptyProject = meta.story({
  ...at({ projectId: "docs" }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/No threads yet/)).toBeVisible();
    await expect(canvas.queryByRole("list", { name: "Threads" })).toBeNull();
    await expect(canvas.getByRole("form", { name: "Start a Chat" })).toBeVisible();
  },
});

/** A Project's Chats, listed as threads with their states. */
export const ProjectWithChats = meta.story({
  ...at({ projectId: "loom" }),
  play: async ({ canvas }) => {
    const threads = await canvas.findByRole("list", { name: "Threads" });
    await expect(threads).toHaveTextContent(needsYou.title);
    await expect(threads).toHaveTextContent("Needs you");
    await expect(canvas.getByRole("link", { name: needsYou.title })).toBeVisible();
    await expect(canvas.getByRole("form", { name: "Commands" })).toBeVisible();
  },
});

/** The URL named a thread the Project doesn't have: the list says so. */
export const UnknownThread = meta.story({
  ...at({ projectId: "loom", threadId: "00000000-0000-4000-8000-000000000000" }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("status")).toHaveTextContent(
      "That thread isn't in this Project.",
    );
  },
});

/** Nothing chosen in the workspace tree yet. */
export const NothingChosen = meta.story({
  ...at({}),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/Choose a Workspace or a Project/)).toBeVisible();
  },
});

/**
 * Context chips on the composer, one of each kind: files, lines, a staged
 * change, images and a file from the computer. Each can be removed before
 * sending; dropping a tab or a file here, or a menu's "Add to agent context",
 * adds them (context-drops.stories.tsx).
 */
export const ContextChips = meta.story({
  ...at({ projectId: "loom", workspaceId: workspace.id }),
  beforeEach: () => {
    useComposerStore.setState({
      chips: {
        [working.id]: [
          { kind: "file", path: "apps/web/src/chats/composer.tsx" },
          { kind: "lines", path: "apps/web/src/chats/thread-view.tsx", start: 12, end: 30 },
          { kind: "diff", path: "README.md", side: "staged" },
          { kind: "image", path: "docs/screenshots/phone.png" },
          { kind: "attached", name: "spec.pdf", path: "C:\\Users\\me\\Desktop\\spec.pdf" },
        ],
      },
    });
    return () => useComposerStore.setState({ chips: {}, waiting: [], agentComposer: null });
  },
  play: async ({ canvas, userEvent }) => {
    const chips = await canvas.findByRole("list", { name: "Context" });
    const labels = () => [...chips.querySelectorAll("li")].map((chip) => chip.textContent);
    await expect(labels()).toEqual([
      "composer.tsx",
      "thread-view.tsx:12–30",
      "README.md · staged changes",
      "phone.png",
      "spec.pdf",
    ]);
    await userEvent.click(
      canvas.getByRole("button", { name: "Remove README.md · staged changes" }),
    );
    await expect(labels()).not.toContain("README.md · staged changes");
    // Files from the computer can be picked as well as dropped.
    await expect(canvas.getByRole("button", { name: "Attach files" })).toBeVisible();
  },
});
