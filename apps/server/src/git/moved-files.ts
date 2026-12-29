// Where a file went that isn't at its path any more, as git tells it: a commit moved
// it, once or several times, or deleted it, or that isn't committed yet. A path here is
// anyone's words: it always comes after `--` and is never a pattern.
//
// It is what issue 48 tried: the last commit that removed the path says where it went,
// and so on from there, until the path exists or nothing took its place.

import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { writeFileAtomic } from "../atomic-file.ts";
import { CommandError, runGitIn, type RunOptions } from "./git-runner.ts";

export interface RemovingCommit {
  hash: string;
  /** The first line of its message. */
  subject: string;
  /** When it was committed, in ms since the epoch. */
  at: number;
}

/** What became of a path: the one the file has now, or the last one it had and what deleted it. */
export type Fate =
  | { path: string; deletedBy?: undefined }
  /** Null for one that is deleted and not committed. */
  | { path: string; deletedBy: RemovingCommit | null };

/** A file that moved more often than this isn't looked for any further. */
const mostMoves = 50;

type Limits = Pick<RunOptions, "signal" | "env">;

const git = async (cwd: string, args: string[], limits: Limits): Promise<string> => {
  const options = {
    ...limits,
    // Nothing a clone left out is fetched for this.
    env: { GIT_NO_LAZY_FETCH: "1", ...limits.env },
  };
  const always = ["--no-optional-locks", "--literal-pathspecs"];
  return (await runGitIn(cwd, [...always, ...args], options)).stdout;
};

/** The commit a checkout is at, or null while there is none. */
export async function headOf(checkout: string, limits: Limits): Promise<string | null> {
  try {
    const args = ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"];
    return (await git(checkout, args, limits)).trim();
  } catch (error) {
    // 1 says there is no commit; anything else that there is no repository.
    if (error instanceof CommandError && error.exitCode === 1) return null;
    throw error;
  }
}

/**
 * Where the file that was at `path` is in the commit `head`. Null when nothing says it
 * was ever there. What `before` can reach was looked through already.
 */
export async function followed(
  repository: string,
  path: string,
  head: string,
  before: readonly string[],
  limits: Limits,
): Promise<Fate | null> {
  const passed = [...before];
  let at = path;
  for (let moves = 0; moves < mostMoves; moves += 1) {
    if (await isFileIn(repository, head, at, limits)) return { path: at };
    const commit = await removedBy(repository, at, head, passed, limits);
    if (!commit) return null;
    const to = await movedTo(repository, commit.hash, at, limits);
    if (to === null) return { path: at, deletedBy: commit };
    at = to;
    // It was there after this commit, so what took it away again isn't before it.
    passed.push(commit.hash);
  }
  return null;
}

async function isFileIn(
  repository: string,
  commit: string,
  path: string,
  limits: Limits,
): Promise<boolean> {
  const args = ["ls-tree", "--full-tree", "-z", commit, "--", path];
  return /^\d+ blob /.test(await git(repository, args, limits));
}

/** The last commit that took the path away, whatever branch it came on. */
async function removedBy(
  repository: string,
  path: string,
  head: string,
  passed: readonly string[],
  limits: Limits,
): Promise<RemovingCommit | null> {
  // What the person set for their own `git log` doesn't count.
  const plain = ["-c", "log.follow=false", "-c", "log.showSignature=false", "log", "-1"];
  const which = ["--full-history", "--no-merges", "--diff-filter=D", "--no-renames"];
  const since = [head, ...passed.map((commit) => `^${commit}`)];
  const args = [...plain, ...which, "--format=%H%x00%ct%x00%s", ...since, "--", path];
  const found = await git(repository, args, limits);
  const [hash, seconds, subject = ""] = found.split("\0");
  if (!hash) return null;
  return { hash, subject: subject.split("\n")[0]!, at: Number(seconds) * 1000 };
}

/** The path a commit gave the file, or null when it deleted it or changed it too much to tell. */
async function movedTo(
  repository: string,
  commit: string,
  path: string,
  limits: Limits,
): Promise<string | null> {
  const args = ["diff-tree", "-r", "-M", "--diff-filter=R", "--no-commit-id"];
  const renames = await git(repository, [...args, "--name-status", "-z", commit, "--"], limits);
  return readChanges(renames).get(path) ?? null;
}

/** Where each file went, by its old path; null for one that was deleted. */
function readChanges(nameStatus: string): Map<string, string | null> {
  const gone = new Map<string, string | null>();
  // `R<how alike>`, the old path and the new one, or `D` and the path, each ended by a NUL.
  const fields = nameStatus.split("\0").values();
  for (const kind of fields) {
    if (kind === "") break;
    const path = fields.next().value ?? "";
    gone.set(path, kind.startsWith("R") ? (fields.next().value ?? null) : null);
  }
  return gone;
}

/** What isn't committed in a checkout, as a digest that is another once that is something else. */
export async function uncommitted(checkout: string, limits: Limits): Promise<string> {
  const args = ["status", "--porcelain=v2", "-z", "--untracked-files=all"];
  return createHash("sha256")
    .update(await git(checkout, args, limits))
    .digest("hex");
}

/**
 * Where a checkout's file went that its commit still has at `path`, as if all that is
 * there were staged. The person's own index isn't touched.
 */
export async function followedUncommitted(
  checkout: string,
  path: string,
  limits: Limits,
): Promise<Fate> {
  const index = (await git(checkout, ["rev-parse", "--git-path", "index"], limits)).trimEnd();
  const folder = await mkdtemp(join(tmpdir(), "loom-moved-"));
  try {
    const scratch = join(folder, "index");
    // A copy knows which files are unchanged, where a new index would have git read them all.
    await writeFileAtomic(scratch, await readFile(resolve(checkout, index)));
    const inScratch = { ...limits, env: { GIT_INDEX_FILE: scratch } };
    await git(checkout, ["add", "--intent-to-add", "--", "."], inScratch);
    const args = ["diff", "-M", "--no-ext-diff", "--diff-filter=RD", "--name-status", "-z"];
    const gone = readChanges(await git(checkout, [...args, "HEAD", "--"], inScratch));
    const to = gone.get(path);
    // Not among them it isn't gone: a sparse checkout, say, leaves it out.
    if (to === undefined) return { path };
    return to === null ? { path, deletedBy: null } : { path: to };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
