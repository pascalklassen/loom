// The person's own GitHub token, for the desktop's updater: Loom's repository
// is private, so its releases are read with it (docs/decisions/
// stack-and-tooling.md, "Packaging"). gh keeps the token; Loom asks for it
// each time and never writes or logs it.

import { homedir } from "node:os";
import { runGh } from "./git-runner.ts";

/** The token `gh auth token` prints for github.com, or null without one. */
export async function githubToken(): Promise<string | null> {
  try {
    const { stdout } = await runGh(["auth", "token", "--hostname", "github.com"], {
      cwd: homedir(),
      kind: "read",
    });
    const token = stdout.trim();
    return token === "" ? null : token;
  } catch {
    // gh missing, or signed out: no token, so no update check.
    return null;
  }
}
