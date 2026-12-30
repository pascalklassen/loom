import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Workspace } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openStores, type Stores } from "../db/stores.ts";
import { runGit } from "../git/git-runner.ts";
import { Projects } from "../projects/projects.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { CreateFromSearch, pullRequestBranches } from "./create-from-search.ts";

// Each test runs the fake gh, a Node process, a few times.
vi.setConfig({ testTimeout: 30_000 });

let dataDir: string;
let repo: string;
let repoDir: string;
let stores: Stores;
let projects: Projects;
let projectId: string;
let open: Workspace[];
let sources: CreateFromSearch;

const git = (cwd: string, ...args: string[]) =>
  runGit(["-c", "user.name=T", "-c", "user.email=t@t.invalid", ...args], {
    cwd,
    kind: "write",
  }).then((result) => result.stdout.trim());

const url = (kind: "issues" | "pull", number: number) =>
  `https://github.invalid/loom/shop/${kind}/${number}`;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-sources-"));
  stores = openStores(dataDir);
  projects = new Projects(stores.db);
  repo = await makeRepo("shop");
  repoDir = dirname(repo);
  const origin = join(repoDir, "origin.git");
  await git(repoDir, "init", "--bare", "--initial-branch=main", origin);
  await git(repo, "remote", "add", "origin", origin);
  await git(repo, "push", "origin", "main");
  projectId = (await projects.add({ path: repo })).id;
  const state = join(repoDir, "fake-gh.json");
  writeFileSync(
    state,
    JSON.stringify({
      repo: "loom/shop",
      issues: [
        { number: 12, url: url("issues", 12), title: "Login fails on Safari", state: "open" },
        { number: 13, url: url("issues", 13), title: "Cart total is wrong", state: "open" },
        { number: 9, url: url("issues", 9), title: "Login was slow", state: "closed" },
      ],
      prs: [
        {
          number: 14,
          url: url("pull", 14),
          head: "fix-login",
          base: "main",
          title: "Fix the login",
          state: "open",
          mergeCommit: null,
        },
        {
          number: 15,
          url: url("pull", 15),
          head: "theirs",
          base: "main",
          title: "Login from a fork",
          fromFork: true,
          state: "open",
          mergeCommit: null,
        },
      ],
    }),
  );
  process.env.LOOM_FAKE_GH = fileURLToPath(new URL("../testing/fake-gh.ts", import.meta.url));
  process.env.LOOM_FAKE_GH_STATE = state;
  open = [];
  sources = new CreateFromSearch({
    projects,
    workspacesNotEnded: () => open,
    branchPrefix: async () => "ada",
  });
});
afterEach(() => {
  delete process.env.LOOM_FAKE_GH;
  delete process.env.LOOM_FAKE_GH_STATE;
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(repoDir, { recursive: true, force: true });
});

/** A Workspace of the Project, open, made from `source`. */
function workspaceFrom(source: Workspace["source"], path = join(repoDir, "wt")): Workspace {
  return {
    id: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f",
    projectId,
    title: "x",
    state: "open",
    source,
    worktree: { path, branch: "x", baseBranch: "main", branchKept: null, notes: [] },
    sessionId: null,
    setup: null,
    check: null,
    landing: null,
    lastError: null,
    createdAt: 0,
    updatedAt: 0,
  };
}

test("words find open issues and PRs, newest first, each saying who holds it", async () => {
  open = [workspaceFrom({ kind: "issue", number: 12, title: "x", url: url("issues", 12) })];
  const found = await sources.search({ projectId, query: "login", among: "github" });
  expect(found.githubError).toBeNull();
  expect(found.items).toEqual([
    {
      kind: "pr",
      number: 15,
      title: "Login from a fork",
      url: url("pull", 15),
      headBranch: "theirs",
      fromFork: true,
      workspaceId: null,
    },
    {
      kind: "pr",
      number: 14,
      title: "Fix the login",
      url: url("pull", 14),
      headBranch: "fix-login",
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
      workspaceId: open[0]!.id,
    },
  ]);
  expect(found.branches).toEqual([]);
});

test("#13, a bare number or a URL names the one item", async () => {
  for (const query of ["#13", "13", url("issues", 13)]) {
    const found = await sources.search({ projectId, query, among: "all" });
    expect(found.items.map((item) => [item.kind, item.number])).toEqual([["issue", 13]]);
    expect(found.branches).toEqual([]);
  }
  const pr = await sources.search({ projectId, query: "#14", among: "all" });
  expect(pr.items.map((item) => [item.kind, item.number, item.headBranch])).toEqual([
    ["pr", 14, "fix-login"],
  ]);
  expect((await sources.search({ projectId, query: "#99", among: "all" })).items).toEqual([]);
});

/** Every gh call fails, printing `stderr`. */
function ghFails(stderr: string): void {
  writeFileSync(process.env.LOOM_FAKE_GH_STATE!, JSON.stringify({ prs: [], failWith: stderr }));
}

test("a gh that isn't signed in says so, and the branches still come", async () => {
  ghFails(
    "To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.",
  );
  const found = await sources.search({ projectId, query: "mai", among: "all" });
  expect(found.githubError).toBe("signed-out");
  expect(found.items).toEqual([]);
  expect(found.branches.map((branch) => branch.name)).toEqual(["main"]);
});

test("a GitHub that can't be reached says so; any other failure says only that it failed", async () => {
  ghFails(
    "error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com",
  );
  expect((await sources.search({ projectId, query: "", among: "all" })).githubError).toBe(
    "unreachable",
  );
  ghFails("GraphQL: Something went wrong while executing your query.");
  expect((await sources.search({ projectId, query: "", among: "all" })).githubError).toBe("failed");
});

test("no gh runs on once the search has answered: it would hold the Project's folder", async () => {
  // Issues take their time, and PRs fail once that one runs.
  const pid = join(repoDir, "issues.pid");
  process.env.LOOM_FAKE_GH = join(repoDir, "gh.mjs");
  writeFileSync(
    process.env.LOOM_FAKE_GH,
    `import { existsSync, renameSync, writeFileSync } from "node:fs";
const pid = ${JSON.stringify(pid)};
if (process.argv[2] === "issue") {
  writeFileSync(pid + ".new", String(process.pid));
  renameSync(pid + ".new", pid);
  setTimeout(() => {}, 20_000);
} else {
  while (!existsSync(pid)) await new Promise((resolve) => setTimeout(resolve, 10));
  console.error("GraphQL: Something went wrong while executing your query.");
  process.exit(1);
}
`,
  );
  expect((await sources.search({ projectId, query: "", among: "all" })).githubError).toBe("failed");
  expect(() => process.kill(Number(readFileSync(pid, "utf8")), 0)).toThrow("ESRCH");
});

test("a PR's branches, read with a gh that isn't signed in, fail in plain words", async () => {
  expect(await pullRequestBranches(repo, 14)).toEqual({ head: "fix-login", base: "main" });
  ghFails("To get started with GitHub CLI, please run:  gh auth login");
  await expect(pullRequestBranches(repo, 14)).rejects.toThrow(
    "The GitHub CLI isn't signed in. Run `gh auth login` in a terminal, then try again",
  );
  ghFails('no pull requests found for branch "14"');
  await expect(pullRequestBranches(repo, 14)).rejects.toThrow("Couldn't read PR #14 from GitHub");
});

test("a URL of another repository names the Project that holds it, if any", async () => {
  const found = await sources.search({
    projectId,
    query: "https://github.com/someone/else/issues/3",
    among: "all",
  });
  expect(found.items).toEqual([]);
  expect(found.elsewhere).toEqual({ repo: "someone/else", projectId: null });
});

test("branches, local and origin's, each saying where it is checked out", async () => {
  await git(repo, "branch", "login-local");
  await git(repo, "push", "origin", "main:refs/heads/login-remote");
  await git(repo, "fetch", "origin");
  const worktree = join(repoDir, "wt");
  await git(repo, "worktree", "add", "-b", "login-held", worktree);
  open = [workspaceFrom(null, worktree)];

  const found = await sources.search({ projectId, query: "login", among: "branches" });
  expect(found.items).toEqual([]);
  expect(found.branches).toEqual([
    {
      name: "login-held",
      remoteOnly: false,
      checkedOut: { kind: "workspace", workspaceId: open[0]!.id },
    },
    { name: "login-local", remoteOnly: false, checkedOut: null },
    { name: "login-remote", remoteOnly: true, checkedOut: null },
  ]);
  const main = await sources.search({ projectId, query: "main", among: "branches" });
  expect(main.branches).toEqual([
    { name: "main", remoteOnly: false, checkedOut: { kind: "main" } },
  ]);
});

test("the smart search finds branches only once something is typed", async () => {
  expect((await sources.search({ projectId, query: "", among: "all" })).branches).toEqual([]);
  expect((await sources.search({ projectId, query: "mai", among: "all" })).branches).toHaveLength(
    1,
  );
});

test("base branches are origin's, then local ones origin lacks, the Project's first, with the prefix", async () => {
  await git(repo, "push", "origin", "main:refs/heads/release");
  await git(repo, "branch", "local-only");
  await git(repo, "fetch", "origin");
  expect(await sources.baseBranches(projectId)).toEqual({
    default: "main",
    branches: [
      { name: "main", remote: true },
      { name: "release", remote: true },
      { name: "local-only", remote: false },
    ],
    prefix: "ada",
  });
});
