// Sources: the GitHub issues and PRs a Workspace can be made from, read with
// `gh` in the Project's folder, so they are its repository's.

import { CommandError, runGh } from "../git/git-runner.ts";
import { WorkspaceError } from "./workspace-error.ts";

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
  try {
    return (await runGh(args, { cwd: repoPath, kind: "network" })).stdout.trim();
  } catch (error) {
    throw new WorkspaceError("invalid", said(error));
  }
}

/**
 * The branches of PR `number`: its head, which the Workspace works on, and its
 * base. A PR from a fork is refused: its branch isn't origin's to push to.
 */
export async function pullRequestBranches(
  repoPath: string,
  number: number,
): Promise<{ head: string; base: string }> {
  const pr = JSON.parse(
    await gh(repoPath, [
      "pr",
      "view",
      String(number),
      "--json",
      "headRefName,baseRefName,isCrossRepository",
    ]),
  ) as { headRefName: string; baseRefName: string; isCrossRepository: boolean };
  if (pr.isCrossRepository) {
    throw new WorkspaceError("invalid", "PRs from forks aren't supported yet");
  }
  return { head: pr.headRefName, base: pr.baseRefName };
}
