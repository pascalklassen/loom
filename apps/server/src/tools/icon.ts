// A Page's icon as an agent gives it.

import { pageIcon } from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";

/** One emoji, or none. */
export function iconIn(given: string | null): string | null {
  if (given === null || given.trim() === "") return null;
  const { success, data } = pageIcon.safeParse(given.trim());
  if (!success) throw new ToolRefusal("An icon is one emoji.");
  return data;
}
