// A Page's icon as an agent gives it.

import { drawnIcon, emojiIn, iconNames, pageIcon } from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";

/** One emoji or one of Loom's own icons, or none. */
export function iconIn(given: string | null): string | null {
  if (given === null || given.trim() === "") return null;
  const { success, data } = pageIcon.safeParse(given.trim());
  if (!success || (emojiIn(data) === null && !drawnIcon(data))) {
    throw new ToolRefusal(
      `An icon is one emoji, or one of these names between colons, such as “:rocket:”, or in a color, “:rocket/blue:”: ${iconNames.join(", ")}.`,
    );
  }
  return data;
}
