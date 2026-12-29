// Where a file went that isn't at its path any more, as git tells it: a commit moved
// it, once or several times, or deleted it, or that isn't committed yet. A path here is
// anyone's words: it always comes after `--` and is never a pattern.
//
// It is what issue 48 tried: the last commit that removed the path says where it went,
// and so on from there, until the path exists or nothing took its place. Then what other
// branches did with it counts: one may have moved what another deleted.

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
  | { path: string; deletedBy: RemovingCommit };

/** A file that so many commits moved or deleted isn't looked for any further. */
const mostRemovals = 50;

/** Where each commit moved files, by the old path. A commit never says anything else. */
export type MovesByCommit = Map<string, ReadonlyMap<string, string | null>>;
/** The moves of so many commits are kept. */
const movesKeptAtMost = 200;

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

/** What the person set for their own `git log` doesn't count. */
const ownSettings = ["log.follow=false", "log.showSignature=false", "log.diffMerges=separate"];
const log = [...ownSettings.flatMap((setting) => ["-c", setting]), "log", "--no-renames"];

/** The commit a checkout is at, or null while there is none. */
export async function headOf(checkout: string, limits: Limits): Promise<string | null> {
  const args = ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"];
  const head = await unlessNo(git(checkout, args, limits));
  return head && head.trim();
}

/** Whether a commit has another in its history. */
export async function isIn(
  repository: string,
  commit: string,
  head: string,
  limits: Limits,
): Promise<boolean> {
  const args = ["merge-base", "--is-ancestor", commit, head];
  return (await unlessNo(git(repository, args, limits))) !== null;
}

/** Null for the 1 that git exits with to say no; more than that says something is wrong. */
async function unlessNo(answer: Promise<string>): Promise<string | null> {
  try {
    return await answer;
  } catch (error) {
    if (error instanceof CommandError && error.exitCode === 1) return null;
    throw error;
  }
}

/**
 * Every path that the commits after `from`, up to `head`, may have brought or taken away.
 * One that isn't among them is as it was at `from`.
 */
export async function touchedSince(
  repository: string,
  from: string,
  head: string,
  limits: Limits,
): Promise<Set<string>> {
  const every = ["-m", "--diff-filter=AD", "--name-only", "-z", "--format="];
  const paths = await git(repository, [...log, ...every, head, `^${from}`, "--"], limits);
  return new Set(paths.split("\0"));
}

/**
 * Where the file that was at `path` is in the commit `head`. Null when nothing says it
 * was ever there. What `before` can reach was looked through already. `moves` holds what
 * was read of commits, for the next search: one commit often moves many files.
 */
export async function followed(
  repository: string,
  path: string,
  head: string,
  before: readonly string[],
  moves: MovesByCommit,
  limits: Limits,
): Promise<Fate | null> {
  let deleted: Extract<Fate, { deletedBy: RemovingCommit }> | null = null;
  // Where to look, the last one first. A commit that was passed says nothing more, nor
  // does any before it.
  const looking = [{ at: path, passed: [...before], again: false }];
  for (let removals = 0; removals < mostRemovals; removals += 1) {
    const next = looking.pop();
    if (!next) break;
    const { at, again } = next;
    if (!again && (await isFileIn(repository, head, at, limits))) return { path: at };
    const inOneCommit = await removedBy(repository, at, head, next.passed, onItsOwn, limits);
    // A merge that lacks what only one side had is most often no more than that side's
    // commit again, so it counts where there is none.
    const commit =
      inOneCommit ??
      (again ? null : await removedBy(repository, at, head, next.passed, fromOneSide, limits));
    if (!commit) continue;
    const passed = [...next.passed, commit.hash];
    looking.push({ at, passed, again: true });
    // None if it deleted the file, or changed it too much to tell.
    const to = (await movesIn(repository, commit.hash, moves, limits)).get(at) ?? null;
    if (to !== null) looking.push({ at: to, passed, again: false });
    else if (!deleted || commit.at > deleted.deletedBy.at)
      deleted = { path: at, deletedBy: commit };
  }
  return deleted;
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

/** Commits that took a file away themselves; of merges, those where every side still had it. */
const onItsOwn = ["-c"];
/** Merges where any side still had it. */
const fromOneSide = ["--merges", "-m"];

/** The last of such commits that took the path away, whatever branch it came on. */
async function removedBy(
  repository: string,
  path: string,
  head: string,
  passed: readonly string[],
  which: readonly string[],
  limits: Limits,
): Promise<RemovingCommit | null> {
  const removals = ["--full-history", "--diff-filter=D", "--name-only", ...which];
  const since = [head, ...passed.map((commit) => `^${commit}`)];
  const args = [...log, "-1", ...removals, "--format=%H%x00%ct%x00%s", ...since, "--", path];
  const found = await git(repository, args, limits);
  const [hash, seconds, subject = ""] = found.split("\0");
  if (!hash) return null;
  return { hash, subject: subject.split("\n")[0]!, at: Number(seconds) * 1000 };
}

async function movesIn(
  repository: string,
  commit: string,
  known: MovesByCommit,
  limits: Limits,
): Promise<ReadonlyMap<string, string | null>> {
  const read = known.get(commit);
  if (read) return read;
  const args = ["diff-tree", "-r", "-m", "-M", "--diff-filter=R", "--no-commit-id"];
  const moves = readChanges(
    await git(repository, [...args, "--name-status", "-z", commit, "--"], limits),
  );
  if (known.size >= movesKeptAtMost) known.clear();
  known.set(commit, moves);
  return moves;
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

/**
 * What a checkout's files became since the commit `head` without being committed, as if
 * all that is there were staged: where each went, or null for one that is deleted. The
 * person's own index isn't touched.
 */
export async function goneUncommitted(
  checkout: string,
  head: string,
  limits: Limits,
): Promise<ReadonlyMap<string, string | null>> {
  const index = (await git(checkout, ["rev-parse", "--git-path", "index"], limits)).trimEnd();
  const folder = await mkdtemp(join(tmpdir(), "loom-moved-"));
  try {
    const scratch = join(folder, "index");
    // A copy knows which files are unchanged, where a new index would have git read them all.
    await writeFileAtomic(scratch, await readFile(resolve(checkout, index)));
    const inScratch = { ...limits, env: { GIT_INDEX_FILE: scratch } };
    await git(checkout, ["add", "--intent-to-add", "--", "."], inScratch);
    const args = ["diff", "-M", "--no-ext-diff", "--diff-filter=RD", "--name-status", "-z"];
    return readChanges(await git(checkout, [...args, head, "--"], inScratch));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
