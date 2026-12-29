import type { Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { sampleBackups } from "../../.storybook/story-data.ts";
import { backupsQuery } from "../backups/backups-query.ts";
import {
  chatsInStates,
  sampleSessions,
  sampleWaitingChat,
  sampleWorkspaceId,
  tell,
} from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { orpc, type client } from "../rpc/client.ts";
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

const minute = 60_000;
const now = Date.now();
/** Three wait, the question for the shortest time, in the order the server happens to send them. */
const three: Session[] = [
  { ...chat, updatedAt: now - 40 * minute },
  { ...sampleWaitingChat, updatedAt: now - 2 * minute },
  { ...chatsInStates.command.session, updatedAt: now - 9 * minute },
  ...sampleSessions.slice(1),
];
const titles = (list: HTMLElement) =>
  within(list)
    .getAllByRole("article")
    .map((each) => each.getAttribute("aria-label"));
const newestFirst = [sampleWaitingChat.title, chatsInStates.command.session.title, chat.title];

/**
 * Three Sessions wait, across places, the newest first: a Workspace's chat with
 * a question, a Project's Chat with a command to run, and one with an edit.
 * Each is answered on the spot, or opened; the working and idle ones aren't listed.
 */
export const ThreeThings = meta.story({
  ...inbox(three),
  play: async ({ canvas }) => {
    const list = canvas.getByRole("list", { name: "Waiting for you" });
    await expect(titles(list)).toEqual(newestFirst);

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

/** One answered, and its card says how, stays where it is for a moment, so nothing moves under the person's thumb. */
export const OneAnswered = meta.story({
  ...inbox(three),
  play: async ({ canvas, loaded }) => {
    const list = canvas.getByRole("list", { name: "Waiting for you" });
    const answered = chatsInStates.command.session;
    const name = `Approval for ${answered.title}`;
    const card = within(await within(list).findByRole("region", { name }));
    // What the server tells of an answer: the Transcript's entry, then the Session.
    tell(answered, {
      type: "waiting-answered",
      waitingId: "p-w1",
      answer: { kind: "option", optionId: "allow" },
      by: "desktop",
    });
    (loaded.queryClient as QueryClient).setQueryData<Session[]>(sessionsQuery.queryKey, (all) =>
      all?.map((each) =>
        each.id === answered.id ? { ...each, state: "working", updatedAt: now } : each,
      ),
    );
    await waitFor(() =>
      expect(within(list).getByRole("article", { name: answered.title })).toHaveTextContent(
        "Working",
      ),
    );
    await expect(await card.findByRole("status")).toHaveTextContent(
      "Allow. Answered on the desktop.",
    );
    await expect(card.queryByRole("button")).toBeNull();
    await expect(titles(list)).toEqual(newestFirst);
  },
});

/** The server takes each answer, and tells the Transcript and the list of Sessions of it. */
const takesAnswers = seeded((queryClient) =>
  queryClient.setMutationDefaults(orpc.session.answer.mutationKey(), {
    mutationFn: async (input: Parameters<typeof client.session.answer>[0]) => {
      const { sessionId, waitingId, answer, client: by } = input;
      const session = three.find(({ id }) => id === sessionId)!;
      tell(session, { type: "waiting-answered", waitingId, answer, by });
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (all) =>
        all?.map((each) => (each.id === sessionId ? { ...each, state: "working" } : each)),
      );
    },
  }),
);

/**
 * Answered with the keyboard alone: the focus passes to the next thing that waits,
 * the ones above included, and to the title once nothing does. It lands on the
 * card and on no button, so that a key pressed twice answers nothing unread.
 */
export const OneAfterTheOther = meta.story({
  ...inbox(three),
  beforeEach: takesAnswers,
  play: async ({ canvas, userEvent }) => {
    const card = (name: string) => canvas.findByRole("region", { name });
    const command = await card(`Approval for ${chatsInStates.command.session.title}`);
    within(command).getByRole("button", { name: "Allow" }).focus();
    await userEvent.keyboard("{Enter}");
    const edit = await card(`Approval for ${chat.title}`);
    await waitFor(() => expect(edit).toHaveFocus());

    within(edit).getAllByRole("button", { name: "Allow" })[0]!.focus();
    await userEvent.keyboard("{Enter}");
    const question = await card(`Question for ${sampleWaitingChat.title}`);
    await waitFor(() => expect(question).toHaveFocus());

    within(question).getByRole("button", { name: "Lucide outlines" }).focus();
    await userEvent.keyboard(" ");
    within(question).getByRole("button", { name: "Answer" }).focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(canvas.getByRole("heading", { name: "Inbox" })).toHaveFocus());
  },
});

const day = 24 * 60 * minute;
/** The folder for the second copy has been away for 8 days. */
const lateCopy = {
  beforeEach: seeded((queryClient) =>
    queryClient.setQueryData(backupsQuery.queryKey, {
      ...sampleBackups,
      secondCopy: {
        folder: "E:\\Loom backups",
        copiedAt: now - 8 * day,
        problem: "The folder isn't there. Is its disk connected?",
        lateDays: 8,
      },
    }),
  ),
};

/** No chat waits, but the second copy of Loom is late: how late, why, and the way to change that. */
export const ALateCopy = meta.story({
  ...inbox(sampleSessions.map((session) => ({ ...session, state: "idle" }))),
  ...lateCopy,
  play: async ({ canvas }) => {
    const notice = canvas.getByRole("link", { name: /^No second copy of Loom for 8 days/ });
    await expect(notice).toHaveTextContent("The folder isn't there. Is its disk connected?");
    await expect(notice).toHaveAttribute("href", expect.stringContaining("/settings#backups"));
    await expect(canvas.queryByText(/^Nothing needs you\./)).toBeNull();
  },
});

/** Chats that wait come first: they hold an agent up. */
export const ALateCopyBelowAChat = meta.story({
  ...inbox([sampleWaitingChat]),
  ...lateCopy,
  play: async ({ canvas }) => {
    const chatItem = canvas.getByRole("article", { name: sampleWaitingChat.title });
    const notice = canvas.getByRole("link", { name: /^No second copy of Loom/ });
    await expect(chatItem.compareDocumentPosition(notice)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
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
    // The note's words fit its field.
    const note = canvas.getAllByRole<HTMLInputElement>("textbox", {
      name: "Note to the agent",
    })[0]!;
    const { font, paddingLeft, paddingRight } = getComputedStyle(note);
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = font;
    await expect(pen.measureText(note.placeholder).width).toBeLessThanOrEqual(
      note.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight),
    );
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
});
