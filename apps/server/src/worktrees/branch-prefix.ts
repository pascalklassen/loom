// What goes before the slug of a branch Loom makes: the person's git username,
// a prefix of their own, or nothing (docs/adr/0002-new-workspace-from-a-source.md).
// The username is the Project's own: its git config, then the gh login when
// the repository is on GitHub, then `user.name` when it can name a branch.

import type { BranchPrefixSetting } from "@loom/contract";
import { CommandError, runGh, runGit } from "../git/git-runner.ts";

/** Who gh is signed in as, or null; asked only for a repository on GitHub. */
export type GhLogin = () => Promise<string | null>;

/**
 * Asks gh who is signed in, once while it answers; a failure is asked again
 * next time, since gh may be signed in by then.
 */
export function ghLoginOnce(): GhLogin {
  let known: Promise<string | null> | null = null;
  return () => {
    known ??= runGh(["api", "user", "--jq", ".login"], { cwd: process.cwd(), kind: "network" })
      .then(({ stdout }) => stdout.trim() || null)
      .catch(() => {
        known = null;
        return null;
      });
    return known;
  };
}

/** The prefix the setting gives for the repository at `repoPath`, or null for none. */
export async function branchPrefix(
  repoPath: string,
  setting: BranchPrefixSetting,
  ghLogin: GhLogin,
): Promise<string | null> {
  switch (setting.kind) {
    case "custom":
      return setting.prefix;
    case "none":
      return null;
    default:
      return gitUsername(repoPath, ghLogin);
  }
}

/** The person's username for the repository at `repoPath`, or null when nothing gives one. */
export async function gitUsername(repoPath: string, ghLogin: GhLogin): Promise<string | null> {
  for (const key of ["github.user", "user.username"]) {
    const value = await configValue(repoPath, key);
    if (value && branchSafe(value)) return value;
  }
  if (await onGitHub(repoPath)) {
    const login = await ghLogin().catch(() => null);
    if (login && branchSafe(login)) return login;
  }
  const name = await configValue(repoPath, "user.name");
  return name && branchSafe(name) ? name : null;
}

/** Whether `name` can be one part of a branch name as it is. */
function branchSafe(name: string): boolean {
  return (
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) &&
    !name.includes("..") &&
    !name.endsWith(".") &&
    !name.endsWith(".lock")
  );
}

async function onGitHub(repoPath: string): Promise<boolean> {
  const url = await read(repoPath, ["remote", "get-url", "origin"]);
  return url !== null && /github\.com[:/]/i.test(url);
}

async function configValue(repoPath: string, key: string): Promise<string | null> {
  return (await read(repoPath, ["config", "--get", key])) || null;
}

/** What git printed, trimmed; null when it exited non-zero. */
async function read(repoPath: string, args: string[]): Promise<string | null> {
  try {
    return (await runGit(args, { cwd: repoPath, kind: "read" })).stdout.trim();
  } catch (error) {
    if (error instanceof CommandError && error.failure === "exit") return null;
    throw error;
  }
}
