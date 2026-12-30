// Which Loom this is, so that the report of a crash says what code it was, and is filed by
// itself only for code that others can look at.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { readGitIn } from "../git/git-runner.ts";

export type Build =
  /** `at` is when its code was the newest, in milliseconds since the epoch. */
  | { is: "known"; name: string; at: number }
  /** From a checkout with changes, or commits, that aren't on GitHub's `dev`. */
  | { is: "changed"; name: string }
  | { is: "unknown" };

/** Beside the server's entry in an installed Loom, written by apps/desktop/scripts/package.mjs. */
const releaseFile = z.object({ version: z.string(), builtAt: z.iso.datetime() });

/** The Loom whose server's entry is in `folder`: an installed one, or a checkout of the repository. */
export async function buildAt(folder: string): Promise<Build> {
  const written = await readFile(join(folder, "release.json"), "utf8").catch(() => null);
  if (written !== null) {
    const { version, builtAt } = releaseFile.parse(JSON.parse(written));
    return { is: "known", name: `Loom ${version}`, at: Date.parse(builtAt) };
  }
  // apps/server/src, or apps/server/dist.
  const root = resolve(folder, "..", "..", "..");
  // A worktree's .git is a file.
  if (!existsSync(join(root, ".git"))) return { is: "unknown" };
  try {
    const read = async (...args: string[]) => (await readGitIn(root, args)).stdout.trim();
    const [hash = "", at] = (await read("show", "-s", "--format=%h %ct", "HEAD")).split(" ");
    const name = `commit ${hash}`;
    const changed = await read("status", "--porcelain", "--untracked-files=no");
    const landed = await read("branch", "-r", "--contains", "HEAD", "--format=%(refname:short)");
    const isLanded = landed.split("\n").some((branch) => /^origin\/(dev|main)$/.test(branch));
    return changed === "" && isLanded
      ? { is: "known", name, at: Number(at) * 1000 }
      : { is: "changed", name };
  } catch {
    return { is: "unknown" };
  }
}
