// Test helper: a server whose agent is the stand-in Claude Code CLI, as if it were installed.

import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileAtomic } from "../atomic-file.ts";

const script = fileURLToPath(new URL("../agents/claude/testing/fake-claude.mjs", import.meta.url));

/**
 * The environment for a server started with `--agent claude`; `bin` is an empty folder.
 * Not on Windows, which finds only a real program on PATH, and the stand-in is a script.
 */
export async function standInClaude(bin: string): Promise<Record<string, string>> {
  const run = `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`;
  await writeFileAtomic(join(bin, "claude"), run, { mode: 0o755 });
  // Without a login shell, whose own `claude` would come first.
  return { PATH: [bin, process.env.PATH].join(delimiter), SHELL: "/bin/false" };
}
