// Putting a workspace's change on the base branch: one squash commit, made
// without a working tree and moved onto the base branch by fast-forward or
// compare-and-swap, or merged through a GitHub pull request with `gh`.

import { fetchBranch, originRef } from "../git/branches.ts";
import { CommandError, runGh, runGitIn, type CallKind } from "../git/git-runner.ts";

/** A landing that can't go ahead, with a message fit to show the person. */
export class LandingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LandingError";
  }
}

function git(cwd: string, args: string[], kind: CallKind = "read") {
  return runGitIn(cwd, args, { kind }).then(({ stdout }) => stdout.trim());
}

/** What git or gh said when it failed, as one line. */
function said(error: unknown): string {
  if (error instanceof CommandError) {
    return error.stderr.trim().split("\n").at(-1) || error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

export interface LandSpec {
  /** The Project's main checkout. */
  repoPath: string;
  worktreePath: string;
  /** The Workspace's branch: one Loom made, or the person's or a PR's. */
  branch: string;
  baseBranch: string;
  /**
   * The ref the Worktree started from (`refs/remotes/origin/<base>`, or the
   * local branch). The Workspace's own change starts where its branch forked
   * from it, so commits it brought along from there never land under its title.
   */
  startRef: string;
  /** The workspace's title: the commit message for both commits. */
  title: string;
  /** The issue the Workspace was made from: the squash commit and the PR say they close it. */
  closes?: number;
}

/** "Closes #12", for a Workspace made from issue 12. */
function closing(spec: LandSpec): string | null {
  return spec.closes === undefined ? null : `Closes #${spec.closes}`;
}

export interface Landed {
  /** The squash commit on the base branch. */
  commit: string;
  /** The workspace branch's tip that landed. */
  tip: string;
  prUrl: string | null;
  note: string | null;
}

/** Commits the Worktree's uncommitted files, if any, on the workspace branch. Returns its tip. */
export async function commitAll(worktreePath: string, message: string): Promise<string> {
  const status = await git(worktreePath, ["status", "--porcelain=v1", "--untracked-files=all"]);
  if (status !== "") {
    await git(worktreePath, ["add", "-A"], "write");
    try {
      await git(worktreePath, ["commit", "--no-verify", "-m", message], "write");
    } catch (error) {
      throw new LandingError(`Loom couldn't commit the Workspace's files: ${said(error)}`);
    }
  }
  return git(worktreePath, ["rev-parse", "HEAD"]);
}

/** Lands the workspace branch on the base branch on this machine. */
export async function landLocally(spec: LandSpec): Promise<Landed> {
  const tip = await commitAll(spec.worktreePath, spec.title);
  await catchUpWithOrigin(spec);
  const baseRef = `refs/heads/${spec.baseBranch}`;
  const baseTip = await git(spec.repoPath, ["rev-parse", baseRef]);
  const started = await git(spec.repoPath, ["merge-base", tip, spec.startRef]);
  const commit = await squashOnto(spec, baseTip, tip, started);
  await moveBranch(spec.repoPath, spec.baseBranch, baseTip, commit);
  return { commit, tip, prUrl: null, note: null };
}

/** Lands the workspace branch through a GitHub pull request into the base branch. */
export async function landByPullRequest(spec: LandSpec): Promise<Landed> {
  await refuseUnpushedBase(spec);
  const tip = await commitAll(spec.worktreePath, spec.title);
  try {
    await git(
      spec.repoPath,
      ["push", "origin", `${spec.branch}:refs/heads/${spec.branch}`],
      "network",
    );
  } catch (error) {
    throw new LandingError(`Loom couldn't push ${spec.branch} to origin: ${said(error)}`);
  }

  const gh = async (args: string[], kind: CallKind = "network") => {
    try {
      return (await runGh(args, { cwd: spec.repoPath, kind })).stdout.trim();
    } catch (error) {
      if (error instanceof CommandError && error.failure === "spawn") {
        throw new LandingError(
          "Loom couldn't run gh. Is the GitHub CLI installed and on the PATH?",
        );
      }
      throw new LandingError(`gh ${args.slice(0, 2).join(" ")} failed: ${said(error)}`);
    }
  };

  const open = JSON.parse(
    await gh([
      "pr",
      "list",
      "--head",
      spec.branch,
      "--base",
      spec.baseBranch,
      "--state",
      "open",
      "--json",
      "number,url",
      "--limit",
      "1",
    ]),
  ) as { number: number; url: string }[];
  let pr = open[0];
  if (!pr) {
    await gh([
      "pr",
      "create",
      "--head",
      spec.branch,
      "--base",
      spec.baseBranch,
      "--title",
      spec.title,
      "--body",
      [`Made with Loom in \`${spec.branch}\`.`, closing(spec)].filter(Boolean).join("\n\n"),
    ]);
    pr = JSON.parse(await gh(["pr", "view", spec.branch, "--json", "number,url"])) as {
      number: number;
      url: string;
    };
  }

  await gh([
    "pr",
    "merge",
    String(pr.number),
    "--squash",
    "--match-head-commit",
    tip,
    "--subject",
    spec.title,
    ...(spec.closes === undefined ? [] : ["--body", closing(spec)!]),
  ]);
  const merged = JSON.parse(
    await gh(["pr", "view", String(pr.number), "--json", "mergeCommit"]),
  ) as {
    mergeCommit: { oid: string } | null;
  };
  const commit = merged.mergeCommit?.oid;
  if (!commit) throw new LandingError(`GitHub didn't report a merge commit for ${pr.url}`);

  // Bring the local base branch up to origin's, where that is a fast-forward.
  let note: string | null = null;
  try {
    await git(spec.repoPath, ["fetch", "origin", spec.baseBranch], "network");
    const remoteTip = await git(spec.repoPath, [
      "rev-parse",
      `refs/remotes/origin/${spec.baseBranch}`,
    ]);
    const localTip = await git(spec.repoPath, ["rev-parse", `refs/heads/${spec.baseBranch}`]);
    if (localTip !== remoteTip) {
      if (await isAncestor(spec.repoPath, localTip, remoteTip)) {
        await moveBranch(spec.repoPath, spec.baseBranch, localTip, remoteTip);
      } else {
        note = `The local ${spec.baseBranch} has commits origin doesn't, so Loom left it as it was.`;
      }
    }
  } catch (error) {
    note = `Landed on GitHub, but Loom couldn't update the local ${spec.baseBranch}: ${said(error)}`;
  }
  return { commit, tip, prUrl: pr.url, note };
}

/**
 * Fetches origin's base branch and moves the local one up to it, where that
 * is a fast-forward, so a local landing goes on top of what origin has. A
 * Workspace that started from the local branch, a fetch that fails, or a
 * local branch with commits of its own leave the local branch as it is.
 */
async function catchUpWithOrigin(spec: LandSpec): Promise<void> {
  const remote = originRef(spec.baseBranch);
  if (spec.startRef !== remote) return;
  await fetchBranch(spec.repoPath, spec.baseBranch).catch(() => {});
  const remoteTip = await git(spec.repoPath, ["rev-parse", remote]);
  const localTip = await git(spec.repoPath, ["rev-parse", `refs/heads/${spec.baseBranch}`]);
  if (localTip !== remoteTip && (await isAncestor(spec.repoPath, localTip, remoteTip))) {
    await moveBranch(spec.repoPath, spec.baseBranch, localTip, remoteTip);
  }
}

/**
 * Refuses a PR landing whose workspace started from base-branch commits origin
 * doesn't have: pushed with the workspace branch, they would be squashed into
 * the PR under its title. Only a Workspace that started from the local branch
 * can have them.
 */
async function refuseUnpushedBase(spec: LandSpec): Promise<void> {
  if (spec.startRef === originRef(spec.baseBranch)) return;
  try {
    await git(spec.repoPath, ["fetch", "origin", spec.baseBranch], "network");
  } catch (error) {
    throw new LandingError(`Loom couldn't fetch ${spec.baseBranch} from origin: ${said(error)}`);
  }
  const startedFrom = await git(spec.repoPath, [
    "merge-base",
    `refs/heads/${spec.branch}`,
    `refs/heads/${spec.baseBranch}`,
  ]);
  const unpushed = Number(
    await git(spec.repoPath, [
      "rev-list",
      "--count",
      startedFrom,
      `^refs/remotes/origin/${spec.baseBranch}`,
    ]),
  );
  if (unpushed === 0) return;
  const commits = unpushed === 1 ? "1 commit" : `${unpushed} commits`;
  throw new LandingError(
    `This Workspace started from ${commits} on ${spec.baseBranch} that origin doesn't have, and a pull request would carry ${unpushed === 1 ? "it" : "them"} along. Push ${spec.baseBranch} first (git push origin ${spec.baseBranch}), then land again, or choose Merge here.`,
  );
}

/**
 * One commit on `baseTip` with the Workspace's own change applied: what `tip`
 * changed since `started`, where the Workspace's branch forked.
 */
async function squashOnto(
  spec: LandSpec,
  baseTip: string,
  tip: string,
  started: string,
): Promise<string> {
  // `merge-tree --merge-base` needs git 2.40, and Loom takes 2.38 (Debian 12
  // has 2.39). The same merge: two throwaway commits whose one parent is where
  // the Workspace started, carrying the base branch's files and the
  // Workspace's, merge with exactly that as their base. git's gc drops them.
  const onStart = (side: string) =>
    git(
      spec.repoPath,
      [
        "-c",
        "user.name=Loom",
        "-c",
        "user.email=loom@localhost",
        "commit-tree",
        `${side}^{tree}`,
        "-p",
        started,
        "-m",
        "landing",
      ],
      "write",
    );
  const [baseSide, ownSide] = await Promise.all([onStart(baseTip), onStart(tip)]);
  let tree: string;
  try {
    tree = (
      await git(spec.repoPath, ["merge-tree", "--write-tree", "--name-only", baseSide, ownSide])
    ).split("\n")[0]!;
  } catch (error) {
    if (error instanceof CommandError && error.failure === "exit" && error.exitCode === 1) {
      // stdout: the tree, the conflicted files, a blank line, then messages.
      const conflicted = error.stdout.split("\n\n")[0]!.split("\n").slice(1).filter(Boolean);
      const shown = conflicted.slice(0, 10).join(", ");
      throw new LandingError(
        `The Workspace's change conflicts with ${spec.baseBranch}${shown ? ` in ${shown}` : ""}. Ask the agent to merge ${spec.baseBranch} into its branch and resolve it.`,
      );
    }
    throw error;
  }
  if (tree === (await git(spec.repoPath, ["rev-parse", `${baseTip}^{tree}`]))) {
    throw new LandingError(`There's nothing to land: ${spec.baseBranch} already has this change.`);
  }
  const message = [spec.title, closing(spec)].filter(Boolean).join("\n\n");
  return git(spec.repoPath, ["commit-tree", tree, "-p", baseTip, "-m", message], "write");
}

/**
 * Moves `branch` from `from` to `to`, a descendant. Where it is checked out,
 * `merge --ff-only` moves the files too and refuses to overwrite local
 * changes; elsewhere `update-ref` swaps it only if it still points at `from`.
 */
async function moveBranch(
  repoPath: string,
  branch: string,
  from: string,
  to: string,
): Promise<void> {
  const checkedOut = await checkoutOf(repoPath, branch);
  try {
    if (checkedOut) {
      await git(checkedOut, ["merge", "--ff-only", "--no-verify", to], "write");
    } else {
      await git(repoPath, ["update-ref", `refs/heads/${branch}`, to, from], "write");
    }
  } catch (error) {
    throw new LandingError(
      checkedOut
        ? `Loom couldn't move ${branch} in ${checkedOut}: ${said(error)}. Commit or put away the changes there, then land again.`
        : `${branch} moved while Loom was landing. Land again.`,
    );
  }
}

/** Where `branch` is checked out, if anywhere. */
async function checkoutOf(repoPath: string, branch: string): Promise<string | null> {
  const listing = await git(repoPath, ["worktree", "list", "--porcelain"]);
  let path: string | null = null;
  for (const line of listing.split("\n")) {
    if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
    if (line === `branch refs/heads/${branch}` && path) return path;
  }
  return null;
}

async function isAncestor(repoPath: string, older: string, newer: string): Promise<boolean> {
  try {
    await git(repoPath, ["merge-base", "--is-ancestor", older, newer]);
    return true;
  } catch {
    return false;
  }
}
