// Test helper: a real git repository in a new temp folder, made through the
// git runner like everything else that runs git.

import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runGit } from "../git/git-runner.ts";

/**
 * Creates `<temp>/<name>` as a repository with one commit on `branch`, the
 * temp folder made under `parent` (default: the OS temp folder). Returns its
 * path; the caller deletes the parent folder.
 */
export async function makeRepo(
  name = "sample-repo",
  branch = "main",
  parent = tmpdir(),
): Promise<string> {
  // The real path: on some machines tmpdir() is a short or linked alias.
  const path = join(realpathSync.native(mkdtempSync(join(parent, "loom-repo-"))), name);
  mkdirSync(path);
  const git = (...args: string[]) => runGit(args, { cwd: path, kind: "write" });
  await git("init", `--initial-branch=${branch}`);
  await git(
    "-c",
    "user.name=Loom Test",
    "-c",
    "user.email=test@loom.invalid",
    "commit",
    "--allow-empty",
    "-m",
    "First",
  );
  return path;
}
