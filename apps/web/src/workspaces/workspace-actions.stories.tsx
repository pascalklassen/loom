import type { CommandRun, Project, Session, Workspace } from "@loom/contract";
import { useQueryClient } from "@tanstack/react-query";
import { expect, waitFor, within } from "storybook/test";
import preview from "../../.storybook/preview.tsx";
import { sampleSessions } from "../chats/chat-samples.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { WorkspaceActions } from "./workspace-actions.tsx";

// A Workspace's actions on top of the Changes panel: Land, Close and the Check,
// as the Workspace lifecycle allows them. A withheld action shows, disabled,
// with its reason beside it.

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
    source: null,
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
  component: WorkspaceActions,
  tags: ["ai-generated"],
  args: { checkOutput: "" },
  // The Changes panel's width, in the left area.
  decorators: [
    (Story) => (
      <div className="w-[300px] bg-sidebar text-sidebar-foreground">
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

/** Open, with a green check: everything is offered. */
export const Open = meta.story({
  args: { workspace: workspace({ check: run("check", "passed") }), session: idle },
  decorators: withCheck,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Land" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Close" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Run again" })).toBeEnabled();
    await expect(canvas.getByTestId("check-state")).toHaveTextContent("Check passed");
  },
});

/** A PR's Workspace lands only by merging its PR: Land offers no local merge. */
export const LandingAPullRequestsWorkspace = meta.story({
  args: {
    workspace: workspace({
      check: run("check", "passed"),
      source: {
        kind: "pr",
        number: 14,
        title: "Fix the login redirect",
        url: "https://github.com/pascalklassen/loom-reimagined/pull/14",
      },
    }),
    session: idle,
  },
  decorators: withCheck,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Land" }));
    const dialog = within(
      await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Land on main" }),
    );
    await expect(dialog.getByText(/Squash-merges PR #14 on GitHub/)).toBeVisible();
    await expect(dialog.queryByRole("radio", { name: /Merge here/ })).not.toBeInTheDocument();
  },
});

/** A Workspace of its own lands here or through a PR; here is the default. */
export const LandingOffersBothRoutes = meta.story({
  args: { workspace: workspace({ check: run("check", "passed") }), session: idle },
  decorators: withCheck,
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Land" }));
    const shown = await within(canvasElement.ownerDocument.body).findByRole("dialog", {
      name: "Land on main",
    });
    // Faded in, so the accessibility check reads its colours whole.
    await waitFor(() => expect(shown.getAnimations().length).toBe(0));
    const dialog = within(shown);
    await expect(dialog.getByRole("radiogroup", { name: "How to land" })).toBeVisible();
    const here = dialog.getByRole("radio", { name: "Merge here" });
    const pr = dialog.getByRole("radio", { name: "Through a pull request" });
    await expect(here).toBeChecked();
    await expect(here).toHaveAccessibleDescription(
      "Commits to main on this machine. Nothing is pushed.",
    );
    // The kit's radios, not the browser's.
    await expect(pr).toHaveAttribute("data-slot", "radio-group-item");
    await userEvent.click(dialog.getByText("Through a pull request"));
    await expect(pr).toBeChecked();
    await expect(here).not.toBeChecked();
    await expect(dialog.getByRole("button", { name: "Open and merge the PR" })).toBeVisible();
    await userEvent.click(dialog.getByText("Merge here"));
    await expect(here).toBeChecked();
  },
});

/** Land waits for the agent's turn to end, and says so. */
export const AgentWorking = meta.story({
  args: { workspace: workspace({ sessionId: working.id }), session: working },
  play: async ({ canvas }) => {
    const land = canvas.getByRole("button", { name: "Land" });
    await expect(land).toBeDisabled();
    await expect(land).toHaveAccessibleDescription("Landing waits until the agent's turn ends.");
    await expect(canvas.getByRole("button", { name: "Close" })).toBeEnabled();
  },
});

/** A running check can be stopped, and holds back landing. */
export const CheckRunning = meta.story({
  args: {
    workspace: workspace({ check: run("check", "running") }),
    checkOutput: "> pnpm run lint\n",
    session: idle,
  },
  decorators: withCheck,
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Stop" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Land" })).toHaveAccessibleDescription(
      "Landing waits until the check finishes.",
    );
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
    await expect(canvas.getByLabelText("Check output")).toHaveTextContent(/no-unused-vars/);
  },
});

export const Creating = meta.story({
  args: { workspace: workspace({ state: "creating", worktree: null, sessionId: null }) },
  play: async ({ canvas }) => {
    // Busy: both wait, and say why.
    const close = canvas.getByRole("button", { name: "Close" });
    await expect(close).toBeDisabled();
    await expect(close).toHaveAccessibleDescription("Closing waits while the Workspace is busy.");
    await expect(canvas.getByRole("button", { name: "Land" })).toHaveAccessibleDescription(
      "Landing waits while the Workspace is busy.",
    );
  },
});

/** Setup failed: Close is offered, Land waits for an open workspace. */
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
    await expect(canvas.getByRole("button", { name: "Close" })).toBeEnabled();
    await expect(canvas.getByRole("button", { name: "Land" })).toHaveAccessibleDescription(
      "Landing waits until the Workspace is open.",
    );
    // Setup's own error shows with the setup, on the Workspace's page.
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
});

export const Landing = meta.story({
  args: { workspace: workspace({ state: "landing" }), session: idle },
  play: async ({ canvas }) => {
    // A landing closes its own workspace; Close waits for it.
    const close = canvas.getByRole("button", { name: "Close" });
    await expect(close).toBeDisabled();
    await expect(close).toHaveAccessibleDescription("Landing closes the Workspace itself.");
    await expect(canvas.getByRole("button", { name: "Land" })).toBeDisabled();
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
    await expect(canvas.queryByRole("button", { name: /Close|Land/ })).toBeNull();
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

/** The Worktree couldn't be created: nothing is left to do. */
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
    await expect(canvas.queryByRole("button", { name: /Close|Land/ })).toBeNull();
  },
});
