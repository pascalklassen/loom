import type { Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, within } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions, sampleWaitingThread, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { nowhere, WorkbenchPlaceContext, type WorkbenchPlace } from "../workbench/place.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { InboxPanel } from "./inbox-panel.tsx";

/** The Chat waiting on an approval. */
const chat = sampleSessions[0] as Session;

/** The Workspace the waiting thread works in. */
const workspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make the thread view fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\make-the-thread-view-fit-a-phone",
    branch: "loom/make-the-thread-view-fit-a-phone",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: sampleWaitingThread.id,
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
};

/** The inbox with these Sessions, the size of the right area, at a place. */
function inbox(sessions: Session[], place: Partial<WorkbenchPlace> = {}) {
  return {
    decorators: [
      (Story: () => ReactNode, context: { loaded: Record<string, unknown> }) => {
        const queryClient = context.loaded.queryClient as QueryClient;
        queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
        queryClient.setQueryData(sessionsQuery.queryKey, sessions);
        return (
          <WorkbenchPlaceContext value={{ ...nowhere, ...place }}>
            <Story />
          </WorkbenchPlaceContext>
        );
      },
    ],
  };
}

const meta = preview.meta({
  component: InboxPanel,
  tags: ["ai-generated"],
  decorators: [
    (Story) => (
      <div className="h-[640px] w-[400px] overflow-auto rounded-lg border bg-background text-foreground">
        <Story />
      </div>
    ),
  ],
});

/** Nothing waits on the person: the inbox says where Waiting points will show. */
export const Empty = meta.story({
  ...inbox(sampleSessions.map((session) => ({ ...session, state: "idle" }))),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Needs you", level: 1 })).toBeVisible();
    await expect(canvas.getByText(/^Nothing needs you\./)).toBeVisible();
    await expect(canvas.queryByRole("list", { name: "Waiting for you" })).toBeNull();
  },
});

/**
 * Two Sessions wait, across places: a Workspace's thread with a question and
 * a Project's Chat with an approval. Each is answered on the spot, or opened
 * in its thread; the working and idle ones aren't listed.
 */
export const Full = meta.story({
  ...inbox([sampleWaitingThread, ...sampleSessions]),
  play: async ({ canvas }) => {
    const list = canvas.getByRole("list", { name: "Waiting for you" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(2);

    const thread = within(list).getByRole("article", { name: sampleWaitingThread.title });
    const threadLink = within(thread).getByRole("link");
    await expect(threadLink).toHaveTextContent(
      "loom-reimagined › Make the thread view fit a phone",
    );
    await expect(threadLink).toHaveAttribute(
      "href",
      expect.stringContaining(
        `/projects/loom/workspaces/${sampleWorkspaceId}?thread=${sampleWaitingThread.id}`,
      ),
    );
    await expect(
      await within(thread).findByRole("region", {
        name: `Question for ${sampleWaitingThread.title}`,
      }),
    ).toBeVisible();

    const approval = within(list).getByRole("article", { name: chat.title });
    await expect(within(approval).getByRole("link")).toHaveAttribute(
      "href",
      expect.stringContaining(`/projects/loom?thread=${chat.id}`),
    );
    await expect(
      await within(approval).findByRole("region", { name: `Approval for ${chat.title}` }),
    ).toBeVisible();
    await expect(within(approval).getAllByRole("button", { name: "Allow" })[0]).toBeEnabled();
  },
});

/** The Agent panel shows one of the waiting threads: the inbox marks it. */
export const ShowingAThread = meta.story({
  ...inbox([sampleWaitingThread, ...sampleSessions], {
    projectId: "loom",
    workspaceId: sampleWorkspaceId,
    threadId: sampleWaitingThread.id,
  }),
  play: async ({ canvas }) => {
    const thread = canvas.getByRole("article", { name: sampleWaitingThread.title });
    await expect(within(thread).getByRole("link")).toHaveAttribute("aria-current", "true");
    const approval = canvas.getByRole("article", { name: chat.title });
    await expect(within(approval).getByRole("link")).not.toHaveAttribute("aria-current");
  },
});
