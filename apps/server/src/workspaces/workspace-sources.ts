// Sources: what a new Workspace can be made from. GitHub's issues and PRs are
// read with `gh` in the Project's folder, so they are its repository's; the
// Project's branches with git. Each says whether it can be picked: an issue
// or PR an open Workspace already has, a PR from a fork, a branch checked out
// somewhere already.

import { resolve } from "node:path";
import type {
  BaseBranches,
  BranchItem,
  Project,
  SourceItem,
  SourceSearch,
  SourceSearchInput,
  Workspace,
} from "@loom/contract";
import { CommandError, runGh, runGit } from "../git/git-runner.ts";
import { pathKey } from "../paths.ts";
import type { Projects } from "../projects/projects.ts";
import { WorkspaceError } from "./workspace-error.ts";

/** At most this many issues and PRs, and branches, are answered. */
const maxItems = 12;
const maxBranches = 30;

/** What gh said, as one line. */
function said(error: unknown): string {
  if (error instanceof CommandError) {
    if (error.failure === "spawn") {
      return "Loom couldn't run gh. Is the GitHub CLI installed and on the PATH?";
    }
    return error.stderr.trim().split("\n").at(-1) || error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

async function gh(repoPath: string, args: string[]): Promise<string> {
  return (await runGh(args, { cwd: repoPath, kind: "network" })).stdout.trim();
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
    throw new WorkspaceError("invalid", said(error));
  }
  if (pr.isCrossRepository) {
    throw new WorkspaceError("invalid", "PRs from forks aren't supported yet");
  }
  return { head: pr.headRefName, base: pr.baseRefName };
}

/** What the person typed names one item: by its number, or by its URL. */
type Reference =
  | { number: number }
  | { number: number; kind: SourceItem["kind"]; repo: string }
  | null;

function referenceIn(query: string): Reference {
  const number = /^#?(\d+)$/.exec(query);
  if (number) return { number: Number(number[1]) };
  const url = /^https?:\/\/[^/\s]+\/([^/\s]+\/[^/\s]+)\/(issues|pull)\/(\d+)(?:[/?#]\S*)?$/.exec(
    query,
  );
  if (url) {
    return {
      repo: url[1]!,
      kind: url[2] === "pull" ? "pr" : "issue",
      number: Number(url[3]),
    };
  }
  return null;
}

interface GhItem {
  number: number;
  title: string;
  url: string;
  isCrossRepository?: boolean;
}

export interface SourcesOptions {
  projects: Projects;
  /** Every Workspace not closed or failed. */
  openWorkspaces: () => readonly Workspace[];
  /** What goes before the slug of a branch Loom makes for the Project. None when absent. */
  branchPrefix?: (project: Project) => Promise<string | null>;
}

export class Sources {
  readonly #projects: Projects;
  readonly #openWorkspaces: () => readonly Workspace[];
  readonly #branchPrefix: (project: Project) => Promise<string | null>;

  constructor(options: SourcesOptions) {
    this.#projects = options.projects;
    this.#openWorkspaces = options.openWorkspaces;
    this.#branchPrefix = options.branchPrefix ?? (async () => null);
  }

  /**
   * Issues and PRs (unless only branches are wanted), then branches (when they
   * are wanted, and for everything once words are typed). A failing gh is
   * `githubError`; the branches still come.
   */
  async search(input: SourceSearchInput): Promise<SourceSearch> {
    const project = this.#project(input.projectId);
    const query = input.query.trim();
    const reference = referenceIn(query);
    const open = this.#openWorkspaces().filter((workspace) => workspace.projectId === project.id);
    const result: SourceSearch = { items: [], branches: [], elsewhere: null, githubError: null };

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
        result.githubError = said(error);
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
    const project = this.#project(projectId);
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
  async #named(project: Project, number: number, kind?: SourceItem["kind"]): Promise<SourceItem[]> {
    const view = async (noun: "pr" | "issue") => {
      const fields = noun === "pr" ? "number,title,url,isCrossRepository" : "number,title,url";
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

  /** Open issues and PRs whose words match, newest first. */
  async #matching(project: Project, query: string): Promise<SourceItem[]> {
    const list = (noun: "pr" | "issue", fields: string) =>
      gh(project.path, [
        noun,
        "list",
        "--search",
        query,
        "--state",
        "open",
        "--limit",
        String(maxItems),
        "--json",
        fields,
      ]).then((text) => JSON.parse(text) as GhItem[]);
    const [prs, issues] = await Promise.all([
      list("pr", "number,title,url,isCrossRepository"),
      list("issue", "number,title,url"),
    ]);
    return [...prs.map((pr) => itemOf("pr", pr)), ...issues.map((issue) => itemOf("issue", issue))]
      .toSorted((a, b) => b.number - a.number)
      .slice(0, maxItems);
  }

  /** Branches whose names hold `query`: local ones, then those only origin has. */
  async #branches(
    project: Project,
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
      if (project.id === except) continue;
      const named = await gh(project.path, ["repo", "view", "--json", "nameWithOwner"]).then(
        (text) => (JSON.parse(text) as { nameWithOwner: string }).nameWithOwner,
        () => null,
      );
      if (named?.toLowerCase() === repo.toLowerCase()) return project.id;
    }
    return null;
  }

  #project(id: string): Project {
    const project = this.#projects.get(id);
    if (!project) throw new WorkspaceError("not-found", `There's no Project ${id}`);
    return project;
  }
}

function itemOf(kind: SourceItem["kind"], item: GhItem): SourceItem {
  return {
    kind,
    number: item.number,
    title: item.title,
    url: item.url,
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
    else if (ref !== "refs/remotes/origin/HEAD")
      remote.push(ref.slice("refs/remotes/origin/".length));
  }
  return { local: local.toSorted(), remote: remote.toSorted() };
}

/** Each checked-out branch's folder. */
async function checkouts(repoPath: string): Promise<Map<string, string>> {
  const listed = await git(repoPath, ["worktree", "list", "--porcelain", "-z"]);
  const found = new Map<string, string>();
  let path: string | null = null;
  for (const field of listed.split("\0")) {
    if (field.startsWith("worktree ")) path = resolve(field.slice("worktree ".length));
    if (field.startsWith("branch refs/heads/") && path) {
      found.set(field.slice("branch refs/heads/".length), path);
    }
  }
  return found;
}
