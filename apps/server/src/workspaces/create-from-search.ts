// New Workspace's Create From: what a new Workspace can be made from. Its
// Sources (GitHub's issues and PRs) are read with `gh` in the Project's
// folder, so they are its repository's; the Project's branches with git. Each
// says whether it can be picked: a Source a Workspace already has, a PR from
// a fork, a branch checked out somewhere already.

import { resolve } from "node:path";
import { hasRepository, itemReference } from "@loom/contract";
import type {
  BaseBranches,
  BranchItem,
  ProjectWithRepository,
  SourceItem,
  CreateFromResults,
  CreateFromQuery,
  GithubFailure,
  Workspace,
} from "@loom/contract";
import { checkouts, originRef } from "../git/branches.ts";
import { CommandError, runGh, runGit } from "../git/git-runner.ts";
import { pathKey } from "../paths.ts";
import type { Projects } from "../projects/projects.ts";
import { WorkspaceError } from "./workspace-error.ts";

/** At most this many issues and PRs, and branches, are answered. */
const maxItems = 12;
const maxBranches = 30;

/** What gh is asked of a PR: its head branch too, which its Workspace works on. */
const prFields = "number,title,url,headRefName,isCrossRepository";

/** Why gh couldn't search: from how it failed, and the words it printed. */
function githubFailure(error: unknown): GithubFailure {
  if (!(error instanceof CommandError)) return "failed";
  if (error.failure === "spawn") return "no-gh";
  if (error.failure === "timeout") return "unreachable";
  // gh exits 4 when it needs signing in; older versions only say so.
  if (error.exitCode === 4 || /gh auth login|HTTP 401|Bad credentials/i.test(error.stderr)) {
    return "signed-out";
  }
  if (
    /error connecting to|internet connection|dial tcp|no such host|i\/o timeout/i.test(error.stderr)
  ) {
    return "unreachable";
  }
  return "failed";
}

/** Why PR `number` couldn't be read, in plain words, with what mends it. */
function pullRequestFailure(failure: GithubFailure, number: number): string {
  switch (failure) {
    case "no-gh":
      return "The GitHub CLI isn't installed. Install it from cli.github.com, then run `gh auth login`";
    case "signed-out":
      return "The GitHub CLI isn't signed in. Run `gh auth login` in a terminal, then try again";
    case "unreachable":
      return "GitHub can't be reached. Check the connection, then try again";
    case "failed":
      return `Couldn't read PR #${number} from GitHub`;
  }
}

async function gh(repoPath: string, args: string[], signal?: AbortSignal): Promise<string> {
  const options = { cwd: repoPath, kind: "network", ...(signal ? { signal } : {}) } as const;
  return (await runGh(args, options)).stdout.trim();
}

async function git(repoPath: string, args: string[]): Promise<string> {
  return (await runGit(args, { cwd: repoPath, kind: "read" })).stdout.trim();
}

/**
 * The branches of PR `number`: its head, which the Workspace works on, and its
 * base. A PR from a fork is refused: its branch isn't origin's to push to.
 */
export async function pullRequestBranches(
  repoPath: string,
  number: number,
): Promise<{ head: string; base: string }> {
  let pr: { headRefName: string; baseRefName: string; isCrossRepository: boolean };
  try {
    pr = JSON.parse(
      await gh(repoPath, [
        "pr",
        "view",
        String(number),
        "--json",
        "headRefName,baseRefName,isCrossRepository",
      ]),
    ) as typeof pr;
  } catch (error) {
    throw new WorkspaceError("invalid", pullRequestFailure(githubFailure(error), number));
  }
  if (pr.isCrossRepository) {
    throw new WorkspaceError("invalid", "PRs from forks aren't supported yet");
  }
  return { head: pr.headRefName, base: pr.baseRefName };
}

interface GhItem {
  number: number;
  title: string;
  url: string;
  headRefName?: string;
  isCrossRepository?: boolean;
}

export interface CreateFromSearchOptions {
  projects: Projects;
  /** Every Workspace not closed or failed. */
  workspacesNotEnded: () => readonly Workspace[];
  /** What goes before the slug of a branch Loom makes for the Project. None when absent. */
  branchPrefix?: (project: ProjectWithRepository) => Promise<string | null>;
}

export class CreateFromSearch {
  readonly #projects: Projects;
  readonly #workspacesNotEnded: () => readonly Workspace[];
  readonly #branchPrefix: (project: ProjectWithRepository) => Promise<string | null>;

  constructor(options: CreateFromSearchOptions) {
    this.#projects = options.projects;
    this.#workspacesNotEnded = options.workspacesNotEnded;
    this.#branchPrefix = options.branchPrefix ?? (async () => null);
  }

  /**
   * Issues and PRs (unless only branches are wanted), then branches (when they
   * are wanted, and for everything once words are typed). A failing gh is
   * `githubError`; the branches still come.
   */
  async search(input: CreateFromQuery): Promise<CreateFromResults> {
    const project = this.#projects.withRepository(input.projectId);
    const query = input.query.trim();
    const reference = itemReference(query);
    const open = this.#workspacesNotEnded().filter(
      (workspace) => workspace.projectId === project.id,
    );
    const result: CreateFromResults = {
      items: [],
      branches: [],
      elsewhere: null,
      githubError: null,
    };

    if (input.among !== "branches") {
      try {
        if (reference && "repo" in reference) {
          const repo = await gh(project.path, ["repo", "view", "--json", "nameWithOwner"]);
          const own = (JSON.parse(repo) as { nameWithOwner: string }).nameWithOwner;
          if (own.toLowerCase() === reference.repo.toLowerCase()) {
            result.items = await this.#named(project, reference.number, reference.kind);
          } else {
            result.elsewhere = {
              repo: reference.repo,
              projectId: await this.#projectOf(reference.repo, project.id),
            };
          }
        } else if (reference) {
          result.items = await this.#named(project, reference.number);
        } else {
          result.items = await this.#matching(project, query);
        }
      } catch (error) {
        result.githubError = githubFailure(error);
      }
      for (const item of result.items) {
        item.workspaceId =
          open.find(
            (workspace) =>
              workspace.source?.kind === item.kind && workspace.source.number === item.number,
          )?.id ?? null;
      }
    }

    const branchesWanted =
      input.among === "branches" || (input.among === "all" && query && !reference);
    if (branchesWanted) result.branches = await this.#branches(project, query, open);
    return result;
  }

  /**
   * origin's branches, then local ones origin lacks, the Project's base branch
   * first; and the prefix of a branch Loom makes for it.
   */
  async baseBranches(projectId: string): Promise<BaseBranches> {
    const project = this.#projects.withRepository(projectId);
    const { local, remote } = await refs(project.path);
    const branches = [
      ...remote.map((name) => ({ name, remote: true })),
      ...local.filter((name) => !remote.includes(name)).map((name) => ({ name, remote: false })),
    ];
    const first = branches.findIndex((branch) => branch.name === project.baseBranch);
    if (first > 0) branches.unshift(...branches.splice(first, 1));
    return { default: project.baseBranch, branches, prefix: await this.#branchPrefix(project) };
  }

  /** The item `number` names: a PR when it is one, else an issue; none when neither. */
  async #named(
    project: ProjectWithRepository,
    number: number,
    kind?: SourceItem["kind"],
  ): Promise<SourceItem[]> {
    const view = async (noun: "pr" | "issue") => {
      const fields = noun === "pr" ? prFields : "number,title,url";
      try {
        return JSON.parse(
          await gh(project.path, [noun, "view", String(number), "--json", fields]),
        ) as GhItem;
      } catch (error) {
        // gh says so in words; any exit means it isn't one of these.
        if (error instanceof CommandError && error.failure === "exit") return null;
        throw error;
      }
    };
    if (kind !== "issue") {
      const pr = await view("pr");
      if (pr) return [itemOf("pr", pr)];
    }
    if (kind !== "pr") {
      const issue = await view("issue");
      if (issue) return [itemOf("issue", issue)];
    }
    return [];
  }

  /**
   * Open issues and PRs whose words match, newest first. Once one of the two fails the
   * other is stopped, and has ended before this does: on Windows a gh that runs keeps
   * the Project's folder from being moved or deleted.
   */
  async #matching(project: ProjectWithRepository, query: string): Promise<SourceItem[]> {
    const failed = new AbortController();
    const list = async (noun: "pr" | "issue", fields: string) => {
      const search = ["--search", query, "--state", "open", "--limit", String(maxItems)];
      const args = [noun, "list", ...search, "--json", fields];
      return JSON.parse(await gh(project.path, args, failed.signal)) as GhItem[];
    };
    const both = [list("pr", prFields), list("issue", "number,title,url")] as const;
    const [prs, issues] = await Promise.all(both).catch(async (error: unknown) => {
      failed.abort();
      await Promise.allSettled(both);
      throw error;
    });
    return [...prs.map((pr) => itemOf("pr", pr)), ...issues.map((issue) => itemOf("issue", issue))]
      .toSorted((a, b) => b.number - a.number)
      .slice(0, maxItems);
  }

  /** Branches whose names hold `query`: local ones, then those only origin has. */
  async #branches(
    project: ProjectWithRepository,
    query: string,
    open: readonly Workspace[],
  ): Promise<BranchItem[]> {
    const { local, remote } = await refs(project.path);
    const checkedOut = await checkouts(project.path);
    const wanted = (name: string) => name.toLowerCase().includes(query.toLowerCase());
    const where = (name: string): BranchItem["checkedOut"] => {
      const path = checkedOut.get(name);
      if (!path) return null;
      if (pathKey(path) === pathKey(resolve(project.path))) return { kind: "main" };
      const workspace = open.find(
        (candidate) => candidate.worktree && pathKey(candidate.worktree.path) === pathKey(path),
      );
      return workspace
        ? { kind: "workspace", workspaceId: workspace.id }
        : { kind: "elsewhere", path };
    };
    return [
      ...local.filter(wanted).map((name) => ({ name, remoteOnly: false, checkedOut: where(name) })),
      ...remote
        .filter((name) => wanted(name) && !local.includes(name))
        .map((name) => ({ name, remoteOnly: true, checkedOut: null })),
    ].slice(0, maxBranches);
  }

  /** The other Project whose repository is `repo` (`owner/name`), if any. */
  async #projectOf(repo: string, except: string): Promise<string | null> {
    for (const project of this.#projects.list()) {
      if (project.id === except || !hasRepository(project)) continue;
      const named = await gh(project.path, ["repo", "view", "--json", "nameWithOwner"]).then(
        (text) => (JSON.parse(text) as { nameWithOwner: string }).nameWithOwner,
        () => null,
      );
      if (named?.toLowerCase() === repo.toLowerCase()) return project.id;
    }
    return null;
  }
}

function itemOf(kind: SourceItem["kind"], item: GhItem): SourceItem {
  return {
    kind,
    number: item.number,
    title: item.title,
    url: item.url,
    headBranch: kind === "pr" ? (item.headRefName ?? null) : null,
    fromFork: item.isCrossRepository ?? false,
    workspaceId: null,
  };
}

/** The local branches, and origin's as last fetched, each sorted by name. */
async function refs(repoPath: string): Promise<{ local: string[]; remote: string[] }> {
  const listed = await git(repoPath, [
    "for-each-ref",
    "--format=%(refname)",
    "refs/heads",
    "refs/remotes/origin",
  ]);
  const local: string[] = [];
  const remote: string[] = [];
  for (const ref of listed.split("\n").filter(Boolean)) {
    if (ref.startsWith("refs/heads/")) local.push(ref.slice("refs/heads/".length));
    else if (ref !== originRef("HEAD")) remote.push(ref.slice(originRef("").length));
  }
  return { local: local.toSorted(), remote: remote.toSorted() };
}
