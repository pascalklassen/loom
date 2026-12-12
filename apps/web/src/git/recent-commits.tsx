// Recent commits in the Changes panel (plan step 8.11): what the Workspace
// branch has recorded, the person's commits and the agent's alike, newest
// first and with their age; then the last few of the base branch before the
// branch forked, for where it started.

import type { GitCommit, Workspace } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { GitCommitHorizontal } from "lucide-react";
import { useId } from "react";
import { commitAge } from "./commit-age.ts";
import { useRecentCommits } from "./git-query.ts";

/** How many of the base branch's commits show under the branch's own. */
const baseShown = 3;

export function RecentCommits({ workspace }: { workspace: Workspace }) {
  const commits = useRecentCommits(workspace.id);
  const id = useId();
  const own = commits.data?.filter((commit) => commit.onBranch) ?? [];
  const before = commits.data?.filter((commit) => !commit.onBranch).slice(0, baseShown) ?? [];
  const base = workspace.worktree?.baseBranch ?? "the base branch";

  return (
    <div className="pt-1">
      <div className="flex h-7 items-center gap-2 pr-2 pl-4">
        <h3
          id={id}
          className="flex-1 text-2xs font-semibold tracking-wide text-muted-foreground uppercase"
        >
          Recent commits
        </h3>
      </div>
      {commits.isPending ? (
        <p aria-busy="true" className="px-4 py-1 text-row text-muted-foreground">
          Reading the commits…
        </p>
      ) : commits.isError ? (
        <p className="px-4 py-1 text-row text-muted-foreground">
          The commits couldn't be read. {commits.error.message}
        </p>
      ) : (
        <>
          {own.length === 0 && (
            <p className="px-4 py-1 text-row text-muted-foreground">
              Nothing committed on this branch yet.
            </p>
          )}
          <ul aria-labelledby={id}>
            {own.map((commit) => (
              <CommitRow key={commit.hash} commit={commit} />
            ))}
          </ul>
          {before.length > 0 && (
            <>
              <p id={`${id}-base`} className="px-4 pt-2 pb-0.5 text-2xs text-muted-foreground">
                On {base}, before this branch
              </p>
              <ul aria-labelledby={`${id}-base`}>
                {before.map((commit) => (
                  <CommitRow key={commit.hash} commit={commit} muted />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

function CommitRow({ commit, muted }: { commit: GitCommit; muted?: boolean }) {
  return (
    <li className="flex items-start gap-2 px-4 py-1" title={`${commit.subject}\n${commit.author}`}>
      <GitCommitHorizontal aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate text-row", muted && "text-muted-foreground")}>
          {commit.subject}
        </span>
        <span className="truncate text-2xs text-muted-foreground">
          <span className="font-mono">{commit.hash.slice(0, 7)}</span> · {commit.author} ·{" "}
          {commitAge(commit.at)}
        </span>
      </span>
    </li>
  );
}
