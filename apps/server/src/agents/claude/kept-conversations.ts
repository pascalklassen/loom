// Where Claude Code itself keeps a conversation, all that its agent read included:
// `projects/<folder>/<id>.jsonl` in its config folder, with long answers of tools in
// files beside it. `<folder>` is named after where it runs. As CLI 2.1.358 does it.

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { cleanEnvironment } from "../../processes/process-tree.ts";
import type { OffLimits } from "../agent.ts";

/** After so many letters a name ends in a checksum. */
const longestName = 200;

/** Closes every conversation kept of those that run in `folder`; `env` is added to their environment. */
export function conversationsIn(folder: string, env: Record<string, string> = {}): OffLimits[] {
  const { CLAUDE_CONFIG_DIR: config = join(homedir(), ".claude") } = {
    ...cleanEnvironment(),
    ...env,
  };
  // It takes a relative one from where it runs.
  const projects = join(resolve(folder, config.normalize("NFC")), "projects");
  const cwd = realPath(folder);
  // Only macOS spells a name's letters in more than one way.
  const name = (process.platform === "darwin" ? cwd.normalize("NFC") : cwd).replace(
    /[^a-zA-Z0-9]/g,
    "-",
  );
  const kept = name.length > longestName ? `${name.slice(0, longestName)}-*` : name;
  // By both ways to it, when a link leads there.
  return [...new Set([projects, realPath(projects)])].map((each) => ({
    folder: each,
    files: [`${kept}/**`],
  }));
}

/** Without links on the way, also of what isn't there yet. */
function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const above = resolve(path, "..");
    return above === path ? path : join(realPath(above), path.slice(above.length));
  }
}
