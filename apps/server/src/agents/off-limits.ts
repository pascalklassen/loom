// Whether a path is among what no agent may open (`OffLimits`), for what Loom opens
// on an agent's behalf. Claude Code gets the same as rules (claude/session-rules.ts).

import { relative, sep } from "node:path";
import { isInsideOrSame, pathKey } from "../paths.ts";
import type { OffLimits } from "./agent.ts";

/** Both are compared as they are given: follow their links first. */
export function isOffLimits(offLimits: readonly OffLimits[], path: string): boolean {
  return offLimits.some(({ folder, files }) => {
    if (!isInsideOrSame(folder, path)) return false;
    const [name = "", ...inside] = relative(pathKey(folder), pathKey(path)).split(sep);
    return files.some((pattern) => {
      // Each is a name right in the folder, or a folder there with all that is in it (`**`).
      const [first = "", rest] = pattern.split("/");
      if (rest !== undefined && inside.length === 0) return false;
      const named = new RegExp(`^${first.split("*").map(escaped).join(".*")}$`, "i");
      return named.test(name);
    });
  });
}

const escaped = (words: string): string => words.replace(/[\\^$.|?*+()[\]{}]/g, "\\$&");
