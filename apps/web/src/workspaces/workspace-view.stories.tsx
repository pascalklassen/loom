import type { CommandRun, Project, Session, Workspace } from "@loom/contract";
import { useQueryClient } from "@tanstack/react-query";
import { expect } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { ThreadView } from "../chats/thread-view.tsx";
import { projectsQuery } from "../projects/projects-query.ts";
import { WorkspacePage } from "./workspace-view.tsx";

const idle = sampleSessions[1] as Session;
const working = sampleSessions[3] as Session;

const worktree: NonNullable<Workspace["worktree"]> = {
  path: "D:\\loom-worktrees\\loom\\make-the-checkout-faster",
  branch: "loom/make-the-checkout-faster",
  baseBranch: "main",
  branchKept: null,
  notes: [],
};

/** An open workspace whose agent is idle; each story changes what it needs. */
function workspace(fields: Partial<Workspace>): Workspace {
  return {
    id: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f",
    projectId: "loom",
    title: "Make the checkout faster",
    state: "open",
    worktree,
    sessionId: idle.id,
    setup: null,
    check: null,
    landing: null,
    lastError: null,
    createdAt: 0,
    updatedAt: 0,
    ...fields,
  };
}

function run(kind: CommandRun["kind"], state: CommandRun["state"], output = ""): CommandRun {
  return {
    id: `0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f${kind === "setup" ? "0" : "1"}`,
    kind,
    command: kind === "setup" ? "pnpm install" : "pnpm check",
    state,
    exitCode: state === "failed" ? 1 : state === "passed" ? 0 : null,
    output,
    startedAt: 0,
    endedAt: state === "running" ? null : 1,
  };
}

const noOutput = { setup: "", check: "" };

/** The Project's check command is set, so the check bar shows. */
function WithCheckCommand({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  queryClient.setQueryData(projectsQuery.queryKey, (projects: Project[] | undefined) =>
    projects?.map((project) =>
      project.id === "loom" ? { ...project, checkCommand: "pnpm check" } : project,
    ),
  );
  return children;
}

const meta = preview.meta({
  component: WorkspacePage,
  tags: ["ai-generated"],
  // The thread under the header, as the Agent panel draws it.
  args: {
    output: noOutput,
    thread: (sessionId) => <ThreadView sessionId={sessionId} checkout={worktree.path} />,
  },
  decorators: [
    (Story) => (
      <div className="flex h-[700px] w-[900px] flex-col overflow-hidden rounded-lg border">
        <Story />
      </div>
    ),
  ],
});

const withCheck = [
  (Story: () => React.ReactNode) => (
    <WithCheckCommand>
      <Story />
    </WithCheckCommand>
  ),
];

export const Creating = meta.story({
  args: { workspace: workspace({ state: "creating", worktree: null, sessionId: null }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Making the Worktree from the base branch…")).toBeVisible();
    // Busy: Close waits, and nothing else is offered.
    await expect(canvas.getByRole("button", { name: "Close" })).toBeDisabled();
    await expect(canvas.queryByRole("link", { name: "Changes" })).toBeNull();
  },
});

export const SettingUp = meta.story({
  args: {
    workspace: workspace({ state: "setting-up", sessionId: null }),
    output: { setup: "Lockfile is up to date\nPackages: +780\nProgress: resolved 780", check: "" },
  },
  play: async ({ canvas }) => {
    // Closing stops the setup.
    await expect(canvas.getByRole("button", { name: "Close" })).toBeEnabled();
    await expect(canvas.queryByRole("button", { name: "Land" })).toBeNull();
  },
});

export const SetupFailed = meta.story({
  args: {
    workspace: workspace({
      state: "setup-failed",
      sessionId: null,
      setup: run("setup", "failed", "ERR_PNPM_FETCH_404 Not Found\n"),
      lastError: "Setup failed with exit code 1.",
    }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Run setup again" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Start anyway" })).toBeEnabled();
    await expect(canvas.getByRole("link", { name: "Changes" })).toBeVisible();
    // No agent yet, so nothing to land.
    await expect(canvas.queryByRole("button", { name: "Land" })).toBeNull();
  },
});

/** Open, with a green check: everything is offered. */
export const Open = meta.story({
  args: { workspace: workspace({ check: run("check", "passed") }), session: idle },
  decorators: withCheck,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Land" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Close" })).toBeEnabled();
    await expect(canvas.getByRole("link", { name: "Changes" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Run again" })).toBeEnabled();
  },
});

/** Land waits for the agent's turn to end. */
export const AgentWorking = meta.story({
  args: { workspace: workspace({ sessionId: working.id }), session: working },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Land" })).toBeDisabled();
  },
});

/** A running check can be stopped, and holds back landing. */
export const CheckRunning = meta.story({
  args: {
    workspace: workspace({ check: run("check", "running") }),
    output: { setup: "", check: "> pnpm run lint\n" },
    session: idle,
  },
  decorators: withCheck,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Stop" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Land" })).toBeDisabled();
  },
});

/** A failed check's output can go to the agent. */
export const CheckFailed = meta.story({
  args: {
    workspace: workspace({
      check: run("check", "failed", "src/app.ts:4:1 error no-unused-vars\n"),
    }),
    session: idle,
  },
  decorators: withCheck,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Send to agent" })).toBeEnabled();
  },
});

export const Landing = meta.story({
  args: { workspace: workspace({ state: "landing" }), session: idle },
  play: async ({ canvas }) => {
    // A landing closes its own workspace; Close waits for it.
    await expect(canvas.getByRole("button", { name: "Close" })).toBeDisabled();
    await expect(canvas.queryByRole("button", { name: "Land" })).toBeNull();
  },
});

/** The Worktree's removal failed: Close retries it. */
export const CloseFailed = meta.story({
  args: {
    workspace: workspace({
      state: "close-failed",
      sessionId: null,
      lastError:
        "Loom couldn't remove D:\\loom-worktrees\\loom\\make-the-checkout-faster: it is in use.",
    }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Close again" })).toBeEnabled();
    await expect(canvas.getByRole("alert")).toHaveTextContent(/couldn't remove/);
  },
});

export const Closed = meta.story({
  args: {
    workspace: workspace({ state: "closed", worktree: { ...worktree, branchKept: true } }),
    session: idle,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent(/the branch .* is kept/);
    await expect(canvas.queryByRole("button", { name: /Close/ })).toBeNull();
  },
});

export const Landed = meta.story({
  args: {
    workspace: workspace({
      state: "closed",
      worktree: { ...worktree, branchKept: false },
      landing: {
        route: "pr",
        commit: "4d0af7b1c2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7",
        prUrl: "https://github.com/example/shop/pull/12",
        checkOverride: null,
        at: 1,
        note: null,
      },
    }),
    session: idle,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent(/Landed on main as 4d0af7b1c2/);
  },
});

/** The Worktree couldn't be created. */
export const Failed = meta.story({
  args: {
    workspace: workspace({
      state: "failed",
      worktree: null,
      sessionId: null,
      lastError: "Loom couldn't create the Worktree: the base branch main doesn't exist.",
    }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("The workspace couldn't start.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /Close/ })).toBeNull();
  },
});
