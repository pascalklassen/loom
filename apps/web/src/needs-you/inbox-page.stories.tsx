import type { Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, within } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions, sampleWaitingChat, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { InboxPage } from "./inbox-page.tsx";

/** The Chat waiting on an approval. */
const chat = sampleSessions[0] as Session;

/** The Workspace the waiting chat works in. */
const workspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make Loom fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-worktrees\\loom\\make-loom-fit-a-phone",
    branch: "loom/make-loom-fit-a-phone",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: sampleWaitingChat.id,
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
};

/** The Inbox with these Sessions. */
function inbox(sessions: Session[]) {
  return {
    decorators: [
      (Story: () => ReactNode, context: { loaded: Record<string, unknown> }) => {
        const queryClient = context.loaded.queryClient as QueryClient;
        queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
        queryClient.setQueryData(sessionsQuery.queryKey, sessions);
        return <Story />;
      },
    ],
  };
}

const meta = preview.meta({
  component: InboxPage,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <main className="h-svh overflow-auto">
        <Story />
      </main>
    ),
  ],
});

/** Nothing waits on the person: the Inbox says where Waiting points will show. */
export const Empty = meta.story({
  ...inbox(sampleSessions.map((session) => ({ ...session, state: "idle" }))),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Inbox", level: 1 })).toBeVisible();
    await expect(canvas.getByText(/^Nothing needs you\./)).toBeVisible();
    await expect(canvas.queryByRole("list", { name: "Waiting for you" })).toBeNull();
  },
});

/**
 * Two Sessions wait, across places: a Workspace's chat with a question and
 * a Project's Chat with an approval. Each is answered on the spot, or opened; the working and idle ones aren't listed.
 */
export const Full = meta.story({
  ...inbox([sampleWaitingChat, ...sampleSessions]),
  play: async ({ canvas }) => {
    const list = canvas.getByRole("list", { name: "Waiting for you" });
    await expect(within(list).getAllByRole("listitem")).toHaveLength(2);

    const question = within(list).getByRole("article", { name: sampleWaitingChat.title });
    const link = within(question).getByRole("link");
    await expect(link).toHaveTextContent("loom-reimagined › Make Loom fit a phone");
    await expect(link).toHaveAttribute(
      "href",
      expect.stringContaining(`/projects/loom/workspaces/${sampleWorkspaceId}`),
    );
    await expect(
      await within(question).findByRole("region", {
        name: `Question for ${sampleWaitingChat.title}`,
      }),
    ).toBeVisible();

    const approval = within(list).getByRole("article", { name: chat.title });
    await expect(within(approval).getByRole("link")).toHaveAttribute(
      "href",
      expect.stringContaining(`/projects/loom/chats/${chat.id}`),
    );
    await expect(
      await within(approval).findByRole("region", { name: `Approval for ${chat.title}` }),
    ).toBeVisible();
    await expect(within(approval).getAllByRole("button", { name: "Allow" })[0]).toBeEnabled();
  },
});

/** On a phone, as the installed app opens it: answers a thumb can press. */
export const OnAPhone = meta.story({
  ...inbox([sampleWaitingChat, ...sampleSessions]),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, canvasElement }) => {
    await expect(
      await canvas.findByRole("region", { name: `Approval for ${chat.title}` }),
    ).toBeVisible();
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});
