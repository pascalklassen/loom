import type { Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { loadHighlighter } from "../code/highlighter.ts";
import { seedWorkspaceStream, workspacesQuery } from "../workspaces/workspaces-query.ts";
import { AgentPanel } from "./agent-panel.tsx";
import { nowhere, WorkbenchPlaceContext, type WorkbenchPlace } from "./place.ts";

const needsYou = sampleSessions[0] as Session;
const working = sampleSessions[3] as Session;

/** A Workspace whose Session is mid-turn. */
const workspace: Workspace = {
  id: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f",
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
      (context.loaded.queryClient as QueryClient).setQueryData(workspacesQuery.queryKey, [
        workspace,
      ]);
      return (
        <div className="flex h-[800px] w-[420px] flex-col overflow-hidden rounded-lg border">
          <Story />
        </div>
      );
    },
  ],
  beforeEach: () => seedWorkspaceStream({ workspace, output: { setup: "", check: "" } }),
});

/** A Workspace's Session at work: its Transcript streams under the Workspace's header. */
export const WorkingSession = meta.story({
  ...at({ projectId: "loom", workspaceId: workspace.id }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: workspace.title, level: 1 }),
    ).toBeVisible();
    const transcript = await canvas.findByRole("log", { name: "Transcript" });
    await expect(transcript).toHaveTextContent("Counting the routes");
    await expect(canvas.getByRole("button", { name: "Stop" })).toBeEnabled();
    // The edit's file is named relative to the Worktree, and opens as a tab.
    await expect(
      canvas.getByRole("button", { name: "apps/web/src/chats/composer.tsx" }),
    ).toBeVisible();
  },
});

/** A Chat waits on the person: its Waiting points are answered in the thread. */
export const WaitingPoint = meta.story({
  ...at({ projectId: "loom", threadId: needsYou.id }),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole("heading", { name: needsYou.title, level: 1 }),
    ).toBeVisible();
    await expect(canvas.getByTestId("chat-state")).toHaveTextContent("Needs you");
    const approval = await canvas.findByRole("region", { name: "Approval" });
    await expect(approval).toBeVisible();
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
