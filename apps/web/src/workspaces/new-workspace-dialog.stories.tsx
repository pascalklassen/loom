import type { BaseBranches, CreateFromResults, CreateFromQuery, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import { newWorkspaceComposerKey, useComposerStore } from "../chats/composer-store.ts";
import preview from "../../.storybook/preview";
import { sampleProjects } from "../../.storybook/story-data.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { orpc } from "../rpc/client.ts";
import { NewWorkspaceDialog } from "./new-workspace-dialog.tsx";
import { emptyDraft, useNewWorkspaceStore, type NewWorkspaceDraft } from "./new-workspace-store.ts";
import { workspacesQuery } from "./workspaces-query.ts";

const url = (kind: "issues" | "pull", number: number) =>
  `https://github.com/pascalklassen/loom-reimagined/${kind}/${number}`;

/** An open Workspace already made from issue 9, and one on a branch. */
const speedUpLogin: Workspace = {
  id: "2b000000-0000-4000-8000-000000000001",
  projectId: "loom",
  title: "Speed up login",
  state: "open",
  source: {
    kind: "issue",
    number: 9,
    title: "Login is slow on a cold start",
    url: url("issues", 9),
  },
  worktree: {
    path: "D:\\loom-worktrees\\loom\\speed-up-login",
    branch: "pascalklassen/speed-up-login",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: null,
  setup: null,
  check: null,
  landing: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
};

const bases: BaseBranches = {
  default: "main",
  branches: [
    { name: "main", remote: true },
    { name: "release", remote: true },
    { name: "pascalklassen/login-tests", remote: true },
    { name: "spike", remote: false },
  ],
  prefix: "pascalklassen",
};

const recent: CreateFromResults = {
  items: [
    {
      kind: "pr",
      number: 14,
      title: "Fix the login redirect",
      url: url("pull", 14),
      fromFork: false,
      workspaceId: null,
    },
    {
      kind: "issue",
      number: 13,
      title: "Cart total is wrong",
      url: url("issues", 13),
      fromFork: false,
      workspaceId: null,
    },
    {
      kind: "issue",
      number: 12,
      title: "Login fails on Safari",
      url: url("issues", 12),
      fromFork: false,
      workspaceId: null,
    },
  ],
  branches: [],
  elsewhere: null,
  githubError: null,
};

const login: CreateFromResults = {
  items: [
    {
      kind: "pr",
      number: 15,
      title: "Login from a fork",
      url: url("pull", 15),
      fromFork: true,
      workspaceId: null,
    },
    {
      kind: "pr",
      number: 14,
      title: "Fix the login redirect",
      url: url("pull", 14),
      fromFork: false,
      workspaceId: null,
    },
    {
      kind: "issue",
      number: 12,
      title: "Login fails on Safari",
      url: url("issues", 12),
      fromFork: false,
      workspaceId: null,
    },
    {
      kind: "issue",
      number: 9,
      title: "Login is slow on a cold start",
      url: url("issues", 9),
      fromFork: false,
      workspaceId: speedUpLogin.id,
    },
  ],
  branches: [
    { name: "login-rework", remoteOnly: false, checkedOut: null },
    { name: "pascalklassen/login-tests", remoteOnly: true, checkedOut: null },
  ],
  elsewhere: null,
  githubError: null,
};

function seedSearch(
  queryClient: QueryClient,
  input: Omit<CreateFromQuery, "projectId">,
  answer: CreateFromResults,
) {
  queryClient.setQueryData(
    orpc.workspace.createFrom.queryKey({ input: { projectId: "loom", ...input } }),
    answer,
  );
}

/** What the server answers New Workspace in loom-reimagined, with `draft` filled in. */
function withData(
  draft: Partial<NewWorkspaceDraft> = {},
  more?: (queryClient: QueryClient) => void,
) {
  return seeded((queryClient) => {
    queryClient.setQueryData(projectsQuery.queryKey, [
      { ...sampleProjects[0]!, setupCommand: "pnpm install" },
      sampleProjects[1]!,
    ]);
    queryClient.setQueryData(workspacesQuery.queryKey, [speedUpLogin]);
    queryClient.setQueryData(
      orpc.workspace.baseBranches.queryKey({ input: { projectId: "loom" } }),
      bases,
    );
    seedSearch(queryClient, { query: "", among: "all" }, recent);
    seedSearch(queryClient, { query: "login", among: "all" }, login);
    more?.(queryClient);
    // Each story starts with only its own draft: the stores outlive a story.
    useNewWorkspaceStore.setState({ drafts: { loom: { ...emptyDraft, ...draft } } });
    useComposerStore.getState().clearComposer(newWorkspaceComposerKey("loom"));
  });
}

const meta = preview.meta({
  component: NewWorkspaceDialog,
  args: { projectId: "loom", onProjectChange: fn(), onClose: fn(), onAddProject: fn() },
});

/** Radix portals the dialog into <body>, outside the story's canvas. */
async function dialogIn(canvasElement: HTMLElement) {
  const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", {
    name: "New Workspace",
  });
  // Faded in, so the accessibility check reads its colours whole.
  await waitFor(() => expect(dialog.getAnimations().length).toBe(0));
  return within(dialog);
}

/** Nothing filled in: the open issues and PRs are listed, and Create waits for something to name it by. */
export const Empty = meta.story({
  beforeEach: withData(),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(dialog.getByRole("tab", { name: "Anything", selected: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Base branch: origin/main" })).toBeVisible();
    await expect(
      await dialog.findByRole("option", { name: /#12 Login fails on Safari/ }),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create/ })).toBeDisabled();
  },
});

/** Words find a name, issues and PRs, and branches; what can't be picked says why, or opens its holder. */
export const Searching = meta.story({
  beforeEach: withData({ query: "login" }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(
      await dialog.findByRole("option", { name: "Use “login” as the name" }),
    ).toBeVisible();
    await expect(dialog.getByRole("option", { name: /Login from a fork/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(dialog.getByRole("option", { name: /Open Speed up login/ })).toBeVisible();
    await expect(dialog.getByRole("option", { name: /login-rework/ })).toBeVisible();
  },
});

/** Picking an issue names the Workspace after it, fills in a first message, and shows the branch it gets. */
export const PickingAnIssue = meta.story({
  beforeEach: withData({ query: "login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(await dialog.findByRole("option", { name: /#12 Login fails on Safari/ }));
    await expect(
      dialog.getByRole("button", { name: "Remove #12 Login fails on Safari" }),
    ).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
      "Login fails on Safari",
    );
    await expect(dialog.getByRole("textbox", { name: "First message" })).toHaveValue(
      `#12 Login fails on Safari\n${url("issues", 12)}`,
    );
    await expect(dialog.getByText("pascalklassen/login-fails-on-safari")).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create/ })).toBeEnabled();
  },
});

/** A branch picked is checked out as it is: the Workspace takes its name, and the branch can't be renamed. */
export const PickingABranch = meta.story({
  beforeEach: withData({ query: "login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(await dialog.findByRole("option", { name: /login-rework/ }));
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("login-rework");
    await expect(dialog.queryByRole("button", { name: "Name the branch" })).not.toBeInTheDocument();
  },
});

/** A branch named by the person is used exactly; one that exists already is refused before Create. */
export const NamingTheBranch = meta.story({
  beforeEach: withData({ name: "Login tests", branchName: "pascalklassen/login-tests" }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(
      await dialog.findByText("There's already a branch pascalklassen/login-tests."),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Create/ })).toBeDisabled();
  },
});

/** A GitHub that can't be reached says so, and the branches still come. */
export const GitHubUnavailable = meta.story({
  beforeEach: withData({ query: "login" }, (queryClient) =>
    seedSearch(
      queryClient,
      { query: "login", among: "all" },
      {
        ...login,
        items: [],
        githubError: "gh: To use GitHub CLI, please run: gh auth login",
      },
    ),
  ),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(
      await dialog.findByText(/Couldn't search GitHub: gh: To use GitHub CLI/),
    ).toBeVisible();
    await expect(dialog.getByRole("option", { name: /login-rework/ })).toBeVisible();
  },
});

/** A URL of another Project's repository offers to switch to it, keeping what was typed. */
export const AnotherProjectsUrl = meta.story({
  beforeEach: withData(
    { query: "https://github.com/pascalklassen/loom-docs/issues/3" },
    (queryClient) =>
      seedSearch(
        queryClient,
        { query: "https://github.com/pascalklassen/loom-docs/issues/3", among: "all" },
        {
          items: [],
          branches: [],
          githubError: null,
          elsewhere: { repo: "pascalklassen/loom-docs", projectId: "docs" },
        },
      ),
  ),
  play: async ({ canvasElement, userEvent, args }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(
      await dialog.findByRole("option", { name: "It's in loom-docs: switch to that Project" }),
    );
    await expect(args.onProjectChange).toHaveBeenCalledWith("docs");
  },
});

/** The Name tab takes a name as typed; `:` and a shortcode offer emoji for it. */
export const ANameWithAnEmoji = meta.story({
  beforeEach: withData({ tab: "name", name: "Fix login :bu" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(await dialog.findByRole("option", { name: /:bug:/ }));
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("Fix login 🐛");
    await expect(dialog.getByText("pascalklassen/fix-login")).toBeVisible();
  },
});

/** A PR picked works on the PR's own branch, from the PR's base: no base branch to choose, no branch to name. */
export const PickingAPullRequest = meta.story({
  beforeEach: withData({ query: "login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(
      await dialog.findByRole("option", { name: /#14 Fix the login redirect/ }),
    );
    await expect(dialog.getByText("Starts from the PR's branch")).toBeVisible();
    await expect(dialog.getByText("The PR's own branch")).toBeVisible();
    await expect(dialog.queryByRole("button", { name: /^Base branch/ })).not.toBeInTheDocument();
  },
});

/** A name whose branch exists already gets the `-2` the server will give it. */
export const ATakenBranchName = meta.story({
  beforeEach: withData({ name: "Login tests" }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByText("pascalklassen/login-tests-2")).toBeVisible();
  },
});

/** Removing what was picked keeps a name the person typed; Backspace in the empty field removes it too. */
export const RemovingThePick = meta.story({
  beforeEach: withData({ query: "login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(await dialog.findByRole("option", { name: /#12 Login fails on Safari/ }));
    const name = dialog.getByRole("textbox", { name: "Name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Safari login");
    await userEvent.click(dialog.getByRole("button", { name: "Remove #12 Login fails on Safari" }));
    await expect(name).toHaveValue("Safari login");

    await userEvent.type(dialog.getByRole("textbox", { name: "Create from" }), "login");
    await userEvent.click(await dialog.findByRole("option", { name: /login-rework/ }));
    await userEvent.click(dialog.getByRole("textbox", { name: "Create from" }));
    await userEvent.keyboard("{Backspace}");
    await expect(
      dialog.queryByRole("button", { name: "Remove login-rework" }),
    ).not.toBeInTheDocument();
  },
});

/** The first Session's model and permissions sit under the first message. */
export const HowTheAgentWorks = meta.story({
  beforeEach: withData({ name: "Fix login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(dialog.getByRole("button", { name: "Permissions: Ask first" }));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByRole("menuitem", { name: "Accept edits" }));
    await expect(dialog.getByRole("button", { name: "Permissions: Accept edits" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Model: Default model" })).toBeVisible();
    await expect(dialog.getByRole("switch", { name: "Create more" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  },
});

/** A Create the server refuses says why in the dialog, which stays open with what was filled in. */
export const CreateFails = meta.story({
  beforeEach: withData({ name: "Fix login" }, (queryClient) =>
    queryClient.setMutationDefaults(orpc.workspace.create.mutationKey(), {
      mutationFn: async () => {
        throw new Error("loom-reimagined has no branch release to start from");
      },
    }),
  ),
  play: async ({ canvasElement, userEvent, args }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(dialog.getByRole("button", { name: /Create/ }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "Couldn't create the Workspace",
    );
    await waitFor(() => expect(args.onClose).not.toHaveBeenCalled());
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue("Fix login");
  },
});

/** A Project with a setup command offers to run it in the new Workspace; it is on until unticked. */
export const WithASetupCommand = meta.story({
  beforeEach: withData({ name: "Fix login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    const runSetup = dialog.getByRole("checkbox", { name: /Run setup/ });
    await expect(runSetup).toHaveAccessibleName("Run setup pnpm install");
    await expect(runSetup).toBeChecked();
    // The kit's box, not the browser's.
    await expect(runSetup).toHaveAttribute("data-slot", "checkbox");
    await userEvent.click(dialog.getByText("Run setup"));
    await expect(runSetup).not.toBeChecked();
    await userEvent.click(dialog.getByText("Run setup"));
    await expect(runSetup).toBeChecked();
  },
});

/** On a phone it fills the screen, its panes one under the other. */
export const OnAPhone = meta.story({
  beforeEach: withData({ query: "login" }),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByRole("option", { name: /login-rework/ })).toBeVisible();
  },
});
