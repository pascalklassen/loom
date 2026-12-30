import type { BaseBranches, CreateFromResults, CreateFromQuery, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import { pasteInto, writtenIn } from "../../.storybook/message-box.ts";
import { gardenPhoto, sent } from "../attachments/attachment-samples.ts";
import { newWorkspaceComposerKey, useComposerStore } from "../chats/composer-store.ts";
import type { ContextChip } from "../chats/context-chips.ts";
import preview from "../../.storybook/preview";
import { sampleProjects } from "../../.storybook/story-data.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { samplePage } from "../pages/page-samples.ts";
import { pagesQuery } from "../pages/pages-query.ts";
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
      headBranch: "fix-login-redirect",
      fromFork: false,
      workspaceId: null,
    },
    {
      kind: "issue",
      number: 13,
      title: "Cart total is wrong",
      url: url("issues", 13),
      headBranch: null,
      fromFork: false,
      workspaceId: null,
    },
    {
      kind: "issue",
      number: 12,
      title: "Login fails on Safari",
      url: url("issues", 12),
      headBranch: null,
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
      headBranch: "login-from-a-fork",
      fromFork: true,
      workspaceId: null,
    },
    {
      kind: "pr",
      number: 14,
      title: "Fix the login redirect",
      url: url("pull", 14),
      headBranch: "fix-login-redirect",
      fromFork: false,
      workspaceId: null,
    },
    {
      kind: "issue",
      number: 12,
      title: "Login fails on Safari",
      url: url("issues", 12),
      headBranch: null,
      fromFork: false,
      workspaceId: null,
    },
    {
      kind: "issue",
      number: 9,
      title: "Login is slow on a cold start",
      url: url("issues", 9),
      headBranch: null,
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

/**
 * What the server answers New Workspace in loom-reimagined, with `draft` filled
 * in; `more` seeds the rest, after the stores are reset.
 */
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
    // Each story starts with only its own draft: the stores outlive a story.
    useNewWorkspaceStore.setState({ drafts: { loom: { ...emptyDraft, ...draft } }, pending: [] });
    useComposerStore.getState().clearComposer(newWorkspaceComposerKey("loom"));
    more?.(queryClient);
  });
}

const meta = preview.meta({
  component: NewWorkspaceDialog,
  args: {
    projectId: "loom",
    onProjectChange: fn(),
    onClose: fn(),
    onAddProject: fn(),
    onAddRepository: fn(),
  },
});

/** Radix portals the dialog into <body>, outside the story's canvas. */
async function dialogElement(canvasElement: HTMLElement): Promise<HTMLElement> {
  const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", {
    name: "New Workspace",
  });
  // Faded in, so the accessibility check reads its colours whole.
  await waitFor(() => expect(dialog.getAnimations().length).toBe(0));
  // Its fonts loaded, so what a story measures is what stays.
  await canvasElement.ownerDocument.fonts.ready;
  return dialog;
}

async function dialogIn(canvasElement: HTMLElement) {
  return within(await dialogElement(canvasElement));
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
    // Before a name, the branch is described, in the interface's face.
    await expect(dialog.getByText("Named after the Workspace")).not.toHaveClass("font-mono");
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

/**
 * Picking an issue names the Workspace after it, fills in a first message, and
 * shows the branch it gets. The dialog keeps its height from empty, through
 * searching, to the pick.
 */
export const PickingAnIssue = meta.story({
  beforeEach: withData(),
  play: async ({ canvasElement, userEvent }) => {
    const element = await dialogElement(canvasElement);
    const dialog = within(element);
    await dialog.findByRole("option", { name: /#12 Login fails on Safari/ });
    const emptyHeight = element.getBoundingClientRect().height;

    await userEvent.type(dialog.getByRole("textbox", { name: "Create from" }), "login");
    await dialog.findByRole("option", { name: /login-rework/ });
    await expect(element.getBoundingClientRect().height).toBe(emptyHeight);

    await userEvent.click(dialog.getByRole("option", { name: /#12 Login fails on Safari/ }));
    await expect(
      dialog.getByRole("button", { name: "Remove #12 Login fails on Safari" }),
    ).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
      "Login fails on Safari",
    );
    await expect(dialog.getByRole("textbox", { name: "First message" })).toHaveTextContent(
      `#12 Login fails on Safari${url("issues", 12)}`,
    );
    await expect(dialog.getByText("pascalklassen/login-fails-on-safari")).toHaveClass("font-mono");
    await expect(dialog.getByRole("button", { name: /Create/ })).toBeEnabled();
    await expect(element.getBoundingClientRect().height).toBe(emptyHeight);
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

/** A branch named by the person is used exactly, in mono; one that exists already is refused before Create. */
export const NamingTheBranch = meta.story({
  beforeEach: withData({ name: "Login tests", branchName: "pascalklassen/login-tests" }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByRole("alert")).toHaveTextContent(
      "There's already a branch pascalklassen/login-tests.",
    );
    await expect(
      dialog.getByText("pascalklassen/login-tests", { selector: "[role=alert] code" }),
    ).toHaveClass("font-mono");
    const branch = dialog.getByRole("textbox", { name: "Branch" });
    await expect(getComputedStyle(branch).fontFamily).toMatch(/mono/i);
    await expect(dialog.getByRole("button", { name: /Create/ })).toBeDisabled();
  },
});

/** A gh that isn't signed in says so in plain words, with the command that mends it; the branches still come. */
export const GitHubUnavailable = meta.story({
  beforeEach: withData({ query: "login" }, (queryClient) =>
    seedSearch(
      queryClient,
      { query: "login", among: "all" },
      { ...login, items: [], githubError: "signed-out" },
    ),
  ),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByRole("status")).toHaveTextContent(
      "Couldn't search GitHub: the GitHub CLI isn't signed in. Run gh auth login in a terminal, then search again.",
    );
    await expect(dialog.getByText("gh auth login")).toHaveClass("font-mono");
    await expect(dialog.getByRole("option", { name: /login-rework/ })).toBeVisible();
  },
});

/** GitHub failing as `githubError` says, while "login" is searched. */
function githubFails(githubError: NonNullable<CreateFromResults["githubError"]>) {
  return withData({ query: "login" }, (queryClient) =>
    seedSearch(queryClient, { query: "login", among: "all" }, { ...login, items: [], githubError }),
  );
}

/** A server without the GitHub CLI says so, and how to get it. */
export const GitHubNotInstalled = meta.story({
  beforeEach: githubFails("no-gh"),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByRole("status")).toHaveTextContent(
      "Couldn't search GitHub: the GitHub CLI isn't installed. Install it from cli.github.com, then run gh auth login.",
    );
    await expect(dialog.getByText("gh auth login")).toHaveClass("font-mono");
  },
});

/** A GitHub that can't be reached says so. */
export const GitHubUnreachable = meta.story({
  beforeEach: githubFails("unreachable"),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByRole("status")).toHaveTextContent(
      "Couldn't search GitHub: it can't be reached. Check the connection, then search again.",
    );
  },
});

/** Any other failure says only that the search failed, not gh's own words. */
export const GitHubFails = meta.story({
  beforeEach: githubFails("failed"),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByRole("status")).toHaveTextContent(
      "Couldn't search GitHub just now. Search again in a moment.",
    );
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

/** A PR picked works on the PR's head branch, named, from the PR's base: no base branch to choose, no branch to name. */
export const PickingAPullRequest = meta.story({
  beforeEach: withData({ query: "login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(
      await dialog.findByRole("option", { name: /#14 Fix the login redirect/ }),
    );
    await expect(dialog.getByText("Starts from the PR's branch")).toBeVisible();
    await expect(dialog.getByText("fix-login-redirect")).toHaveClass("font-mono");
    await expect(dialog.queryByRole("button", { name: /^Base branch/ })).not.toBeInTheDocument();
    await expect(dialog.queryByRole("button", { name: "Name the branch" })).not.toBeInTheDocument();
  },
});

/** A PR picked whose head branch isn't known is described, in the interface's face. */
export const APullRequestOfUnknownBranch = meta.story({
  beforeEach: withData({
    name: "Speed up the cart",
    picked: {
      kind: "source",
      source: { kind: "pr", number: 16, title: "Speed up the cart", url: url("pull", 16) },
      headBranch: null,
    },
  }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(dialog.getByText("The PR's own branch")).toBeVisible();
    await expect(dialog.getByText("The PR's own branch")).not.toHaveClass("font-mono");
  },
});

/** A name whose branch exists already gets the `-2` the server will give it, and a note says why. */
export const ATakenBranchName = meta.story({
  beforeEach: withData({ name: "Login tests" }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByText("pascalklassen/login-tests-2")).toBeVisible();
    await expect(
      dialog.getByText((_, element) =>
        element?.tagName === "P"
          ? element.textContent === "pascalklassen/login-tests is taken, so this one ends in -2."
          : false,
      ),
    ).toBeVisible();
  },
});

/**
 * Removing what was picked keeps a name the person typed, and takes the first
 * message the pick wrote, unless the person changed it; Backspace in the empty
 * field removes the pick too.
 */
export const RemovingThePick = meta.story({
  beforeEach: withData({ query: "login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    const name = dialog.getByRole("textbox", { name: "Name" });
    const message = dialog.getByRole("textbox", { name: "First message" });
    const search = dialog.getByRole("textbox", { name: "Create from" });

    await userEvent.click(await dialog.findByRole("option", { name: /#12 Login fails on Safari/ }));
    await userEvent.clear(name);
    await userEvent.type(name, "Safari login");
    await userEvent.click(dialog.getByRole("button", { name: "Remove #12 Login fails on Safari" }));
    await expect(name).toHaveValue("Safari login");
    await expect(message).toHaveTextContent(/^$/);

    await userEvent.type(search, "login");
    await userEvent.click(await dialog.findByRole("option", { name: /#12 Login fails on Safari/ }));
    await waitFor(() => expect(message).toHaveFocus());
    await userEvent.keyboard("{Enter}It fails on iOS too.");
    await userEvent.click(search);
    await userEvent.keyboard("{Backspace}");
    await expect(
      dialog.queryByRole("button", { name: "Remove #12 Login fails on Safari" }),
    ).not.toBeInTheDocument();
    await expect(useComposerStore.getState().words[newWorkspaceComposerKey("loom")]).toBe(
      `#12 Login fails on Safari\n${url("issues", 12)}\nIt fails on iOS too.`,
    );
  },
});

const passwordless = "9a000000-0000-4000-8000-000000000011";
const coldStart = "9a000000-0000-4000-8000-000000000012";
/** What a Workspace can start from, and a Database, which it can't. */
const somePages = (queryClient: QueryClient) =>
  queryClient.setQueryData(pagesQuery.queryKey, [
    samplePage(passwordless, "Log in without a password", 5, { icon: "🔑" }),
    samplePage(coldStart, "Speed up login on a cold start", 10),
    samplePage("9a000000-0000-4000-8000-000000000013", "Tasks", 1, { database: true }),
    samplePage("9a000000-0000-4000-8000-000000000014", "Write about login", 2, {
      projectId: "docs",
    }),
    samplePage("9a000000-0000-4000-8000-000000000015", "What people asked for", 60),
    samplePage("9a000000-0000-4000-8000-000000000016", "Fonts to try", 90),
  ]);
/** The second Page's Workspace is open. */
const withPages = (draft: Partial<NewWorkspaceDraft> = {}) =>
  withData(draft, (queryClient) => {
    somePages(queryClient);
    queryClient.setQueryData(workspacesQuery.queryKey, [
      {
        ...speedUpLogin,
        source: { kind: "page", pageId: coldStart },
      },
    ]);
  });

/** Pages are beside issues, PRs and branches, this Project's first; no Database, for that is a list. */
export const PagesToo = meta.story({
  beforeEach: withPages(),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    const pages = within(await dialog.findByRole("group", { name: "Pages" }));
    await expect(pages.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "🔑Log in without a password",
      "Speed up login on a cold startOpen Workspace",
      "What people asked for",
    ]);
    await expect(dialog.getByRole("group", { name: "Issues and PRs" })).toBeVisible();
  },
});

/** Their own tab has them all: another Project's with its name, and one's open Workspace with its own. */
export const SearchingPages = meta.story({
  beforeEach: withPages({ tab: "pages" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findAllByRole("option")).toHaveLength(5);
    await userEvent.type(dialog.getByRole("textbox", { name: "Create from" }), "login");
    // A slip is forgiven, after what is right.
    await waitFor(() =>
      expect(dialog.getAllByRole("option").at(-1)).toHaveTextContent("Log in without a password"),
    );
    await expect(dialog.getAllByRole("option")).toHaveLength(3);
    await expect(dialog.getByRole("option", { name: /Write about login/ })).toHaveTextContent(
      "loom-docs",
    );
    await expect(
      dialog.getByRole("option", { name: /^Speed up login on a cold start Open Workspace$/ }),
    ).toBeVisible();
  },
});

export const NoPageMatches = meta.story({
  beforeEach: withPages({ tab: "pages", query: "invoices" }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByText("No Page matches.")).toBeVisible();
  },
});

/** A Page gives the name and a first message; an issue picked in its place, its own. */
export const PickingAPage = meta.story({
  beforeEach: withPages(),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    const message = dialog.getByRole("textbox", { name: "First message" });
    await userEvent.click(await dialog.findByRole("option", { name: /#12 Login fails on Safari/ }));
    await expect(message).toHaveTextContent("#12 Login fails on Safari");
    await userEvent.click(dialog.getByRole("option", { name: /Log in without a password/ }));
    await expect(
      dialog.getByRole("button", { name: "Remove Log in without a password" }),
    ).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(
      "Log in without a password",
    );
    // It doesn't name the Page, for it would then be mentioned.
    await expect(message).toHaveTextContent(/^Do what this Page describes\.$/);
    await expect(message).toHaveFocus();
    await expect(dialog.getByText("pascalklassen/log-in-without-a-password")).toBeVisible();
  },
});

/** The Page picked has a Workspace open by now: it says so, and leads there. */
export const APageWithAnOpenWorkspace = meta.story({
  beforeEach: withData(
    {
      picked: {
        kind: "page",
        page: { id: passwordless, title: "Log in without a password", icon: "🔑" },
      },
      name: "Log in without a password",
    },
    (queryClient) => {
      somePages(queryClient);
      queryClient.setQueryData(workspacesQuery.queryKey, [
        { ...speedUpLogin, source: { kind: "page", pageId: passwordless } },
      ]);
    },
  ),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(dialog.getByRole("alert")).toHaveTextContent(
      "“Log in without a password” already has an open Workspace.",
    );
    await expect(dialog.getByRole("button", { name: /^Create/ })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Open Workspace" })).toBeVisible();
  },
});

/** The first Session's model, reasoning and permissions sit under the first message. */
export const HowTheAgentWorks = meta.story({
  beforeEach: withData({ name: "Fix login" }),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(dialog.getByRole("button", { name: "Model: Default model" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "Opus" }));
    await userEvent.click(dialog.getByRole("button", { name: "Reasoning: Default reasoning" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "Max" }));
    await userEvent.click(dialog.getByRole("button", { name: "Permissions: Ask first" }));
    await userEvent.click(await body.findByRole("menuitem", { name: "Accept edits" }));
    await expect(dialog.getByRole("button", { name: "Model: Opus" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Reasoning: Max reasoning" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Permissions: Accept edits" })).toBeVisible();
    await expect(dialog.getByRole("switch", { name: "Create more" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  },
});

/** A file from the person's computer sits as a chip above the first message, removable. */
export const AnAttachedFile = meta.story({
  beforeEach: withData({ name: "Fix login" }, () => {
    const chip: ContextChip = {
      kind: "attachment",
      ...sent(61, "safari-console.log"),
    };
    useComposerStore.getState().addChips(newWorkspaceComposerKey("loom"), [chip]);
    useComposerStore
      .getState()
      .setWords(newWorkspaceComposerKey("loom"), "Login fails on Safari; the console is attached.");
  }),
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    const chip = dialog.getByRole("listitem");
    await expect(within(chip).getByText("safari-console.log")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Remove safari-console.log" })).toBeVisible();
    const message = dialog.getByRole("textbox", { name: "First message" });
    await expect(chip.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      message.getBoundingClientRect().top,
    );
  },
});

const glossary = samplePage("9e000000-0000-4000-8000-0000000000d1", "Glossary", 5, {
  projectId: "docs",
  icon: "📖",
});
const beds = samplePage("9e000000-0000-4000-8000-0000000000d2", "Beds for next year", 9);
const makes = fn(async (_input: unknown): Promise<Workspace> => speedUpLogin);

/** What "@" lists: New Workspace lists Pages to start from too. */
const mentionList = { name: "Mention a Page or attach a file" };

/** "@" lists the Pages and the files of the Main checkout. Esc shuts the list, not the dialog. */
export const MentioningAPage = meta.story({
  beforeEach: withData({}, (queryClient) => {
    queryClient.setQueryData(pagesQuery.queryKey, [beds, glossary]);
    seedCheckoutFiles(queryClient, { projectId: "loom" });
  }),
  play: async ({ canvasElement, userEvent, args }) => {
    const element = await dialogElement(canvasElement);
    const dialog = within(element);
    const message = dialog.getByRole("textbox", { name: "First message" });
    await userEvent.type(message, "Read @glos");
    await within(await dialog.findByRole("listbox", mentionList)).findByRole("option", {
      name: /Glossary/,
    });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(dialog.queryByRole("listbox", mentionList)).toBeNull());
    await expect(args.onClose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}@");
    const list = await dialog.findByRole("listbox", mentionList);
    await expect(within(list).getByRole("option", { name: /Beds for next year/ })).toBeVisible();
    // Whole within the dialog, which would cut it off.
    const [shown, around] = [list.getBoundingClientRect(), element.getBoundingClientRect()];
    await expect(shown.top).toBeGreaterThanOrEqual(around.top);
    await expect(shown.bottom).toBeLessThanOrEqual(around.bottom);
  },
});

/** On a phone. */
export const MentioningAPageOnAPhone = MentioningAPage.extend({
  globals: { viewport: { value: "phone" } },
  play: async ({ canvasElement }) => {
    const element = await dialogElement(canvasElement);
    const base = within(element).getByRole("button", { name: /^Base branch/ });
    await expect(base.getBoundingClientRect().right).toBeLessThanOrEqual(
      element.getBoundingClientRect().right,
    );
  },
});

const bedsWords: ContextChip = { kind: "words", pageId: beds.id, words: "Beans by the wall" };

/**
 * Beside the Page it starts from, the first message takes another, words of a third, a
 * picture and a file at once. Enter starts a line in it.
 */
export const WithEverything = meta.story({
  beforeEach: withData(
    {
      picked: {
        kind: "page",
        page: { id: passwordless, title: "Log in without a password", icon: "🔑" },
      },
      name: "Log in without a password",
    },
    (queryClient) => {
      makes.mockClear();
      queryClient.setQueryData(pagesQuery.queryKey, [beds, glossary]);
      queryClient.setMutationDefaults(orpc.workspace.create.mutationKey(), { mutationFn: makes });
      useComposerStore.getState().addChips(newWorkspaceComposerKey("loom"), [bedsWords]);
    },
  ),
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    const message = dialog.getByRole("textbox", { name: "First message" });
    await userEvent.type(message, "Use the words of @glos");
    await within(await dialog.findByRole("listbox", mentionList)).findByRole("option", {
      name: /Glossary/,
    });
    await userEvent.keyboard("{Enter}");
    await expect(
      await dialog.findByText("Claude can read and change this Page and everything in it"),
    ).toBeVisible();
    await userEvent.keyboard("{Enter}Like this:");
    pasteInto(message, [await gardenPhoto("login.svg"), new File(["1,2"], "console.csv")]);
    const chips = await dialog.findByRole("list", { name: "Context" });
    await waitFor(() => expect(within(chips).getAllByRole("listitem")).toHaveLength(3));
  },
});

/** Ctrl+Enter creates, from within the message too. With "Create more" on, the box is empty for the next. */
export const CreatingWithEverything = WithEverything.extend({
  play: async ({ canvasElement, userEvent }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(dialog.getByRole("switch", { name: "Create more" }));
    await WithEverything.input.play!({ canvasElement, userEvent } as never);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(makes).toHaveBeenCalledOnce());
    await expect(makes.mock.calls[0]![0]).toMatchObject({
      text: "Use the words of Glossary \nLike this:",
      mentions: [{ pageId: glossary.id, at: { from: 17, to: 25 } }],
      passages: [{ pageId: beds.id, words: "Beans by the wall" }],
      attachments: [{ name: "login.svg" }, { name: "console.csv" }],
      source: { kind: "page", pageId: passwordless },
    });
    await waitFor(() => expect(dialog.queryByRole("list", { name: "Context" })).toBeNull());
    await expect(writtenIn(dialog.getByRole("textbox", { name: "First message" }))).toBe("");
  },
});

/** With "Create more" on, a Create empties the dialog for the next, keeping where it starts and how its agent works. */
export const CreatingMore = meta.story({
  beforeEach: withData(
    {
      name: "Fix login",
      baseBranch: "release",
      model: "opus",
      reasoning: "high",
      permissionMode: "accept-edits",
    },
    (queryClient) =>
      queryClient.setMutationDefaults(orpc.workspace.create.mutationKey(), {
        mutationFn: async (): Promise<Workspace> => ({
          ...speedUpLogin,
          id: "2b000000-0000-4000-8000-000000000002",
          title: "Fix login",
          state: "creating",
          source: null,
          worktree: null,
        }),
      }),
  ),
  play: async ({ canvasElement, userEvent, args }) => {
    const dialog = await dialogIn(canvasElement);
    await userEvent.click(dialog.getByRole("switch", { name: "Create more" }));
    await userEvent.click(dialog.getByRole("button", { name: /Create/ }));
    await waitFor(() => expect(dialog.getByRole("textbox", { name: "Name" })).toHaveValue(""));
    await expect(dialog.getByRole("button", { name: "Base branch: origin/release" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Model: Opus" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Reasoning: High reasoning" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Permissions: Accept edits" })).toBeVisible();
    await expect(dialog.getByRole("switch", { name: "Create more" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(args.onClose).not.toHaveBeenCalled();
  },
});

/**
 * A Create the server refuses says why in the dialog, as a sentence, and the
 * dialog stays open with what was filled in. While it waits, Create keeps its
 * width as its spinner comes in.
 */
export const CreateFails = meta.story({
  beforeEach: withData({ name: "Fix login", baseBranch: "release" }, (queryClient) =>
    queryClient.setMutationDefaults(orpc.workspace.create.mutationKey(), {
      mutationFn: async () => {
        await new Promise((resolve) => setTimeout(resolve, 600));
        throw new Error("loom-reimagined has no branch `release` to start from");
      },
    }),
  ),
  play: async ({ canvasElement, userEvent, args }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(dialog.getByRole("button", { name: "Base branch: origin/release" })).toBeVisible();
    const create = dialog.getByRole("button", { name: /Create/ });
    const width = create.getBoundingClientRect().width;
    await userEvent.click(create);
    await waitFor(() => expect(create.querySelector(".animate-spin")).not.toBeNull());
    await expect(create.getBoundingClientRect().width).toBe(width);
    const alert = await dialog.findByRole("alert");
    await expect(alert).toHaveTextContent(
      "Couldn't create the Workspace: loom-reimagined has no branch release to start from.",
    );
    await expect(within(alert).getByText("release")).toHaveClass("font-mono");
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

/**
 * On a phone it fills the screen, its panes one under the other, and its
 * footer stays in view, "Create more" and all; Create shows no shortcut.
 */
export const OnAPhone = meta.story({
  beforeEach: withData({ query: "login" }),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvasElement }) => {
    const dialog = await dialogIn(canvasElement);
    await expect(await dialog.findByRole("option", { name: /login-rework/ })).toBeVisible();
    const view = canvasElement.ownerDocument.defaultView!;
    const createMore = dialog.getByRole("switch", { name: "Create more" });
    await expect(createMore).toBeVisible();
    await expect(createMore.getBoundingClientRect().bottom).toBeLessThanOrEqual(view.innerHeight);
    const create = dialog.getByRole("button", { name: /Create/ });
    await expect(create.getBoundingClientRect().bottom).toBeLessThanOrEqual(view.innerHeight);
    await expect(create.querySelector("kbd")).not.toBeVisible();
    // The bar reaches the screen's edge: nothing scrolls past below it.
    const footer = create.closest("[data-slot=dialog-footer]")!;
    await expect(Math.round(footer.getBoundingClientRect().bottom)).toBe(view.innerHeight);
  },
});

const dialogInGerman = async () => {
  const dialog = await screen.findByRole("dialog", { name: "Neuer Workspace" });
  await waitFor(() => expect(dialog.getAnimations().length).toBe(0));
  return within(dialog);
};

/** In German, with results of each kind and GitHub out of reach. */
export const InGerman = meta.story({
  globals: { language: "de-DE" },
  beforeEach: withData({ query: "login" }, (queryClient) =>
    seedSearch(
      queryClient,
      { query: "login", among: "all" },
      { ...login, githubError: "signed-out" },
    ),
  ),
  play: async () => {
    const dialog = await dialogInGerman();
    await expect(
      await dialog.findByRole("option", { name: "„login“ als Namen nehmen" }),
    ).toBeVisible();
    await expect(await dialog.findByRole("status")).toHaveTextContent(
      "Führ gh auth login in einem Terminal aus und such dann erneut.",
    );
    await expect(dialog.getByRole("option", { name: /Aus einem Fork/ })).toBeInTheDocument();
    await expect(dialog.getByText("Heißt wie der Workspace")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Basis-Branch: origin/main" })).toBeVisible();
  },
});

/** In German on a phone: the footer keeps "Weitere anlegen" beside Anlegen. */
export const InGermanOnAPhone = meta.story({
  globals: { language: "de-DE", viewport: { value: "phone" } },
  beforeEach: withData({ query: "login", name: "Anmeldung ohne Passwort" }),
  play: async () => {
    const dialog = await dialogInGerman();
    await expect(dialog.getByRole("switch", { name: "Weitere anlegen" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Anlegen" })).toBeEnabled();
  },
});
