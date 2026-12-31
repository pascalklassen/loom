// A Page's icon as an agent gives it.

import { drawnIcon, drawnIconText, emojiIn, iconNames, pageIcon } from "@loom/contract";
import { iconWords } from "@loom/language/icons";
import { ToolRefusal } from "../agents/agent-tool.ts";

/** There are over 2,000: an agent that guessed wrong hears of these. */
const mostNamed = 30;

/** One emoji or one of Loom's own icons, or none. */
export function iconIn(given: string | null): string | null {
  if (given === null || given.trim() === "") return null;
  const { success, data } = pageIcon.safeParse(given.trim());
  const drawn = success ? drawnIcon(data) : null;
  if (drawn && iconNames.includes(drawn.name)) return drawnIconText(drawn);
  if (!success || emojiIn(data) === null) {
    const like = iconsLike(given);
    throw new ToolRefusal(
      `An icon is one emoji, or one of Google's Material Symbols by its name between colons, such as “:rocket:”, or in a color, “:rocket/blue:”.${like.length > 0 ? ` Close to what you gave: ${like.join(", ")}.` : ""}`,
    );
  }
  return data;
}

/** Those that share a word with what was given, first those that have it in their name. */
function iconsLike(given: string): string[] {
  const asked = given
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter((word) => word.length > 1);
  const share = (its: readonly string[]) => asked.filter((word) => its.includes(word)).length;
  return iconNames
    .map((name) => {
      const parts = name.split("_");
      return { name, much: share(parts) / parts.length + share(iconWords(name).others) / 100 };
    })
    .filter(({ much }) => much > 0)
    .toSorted((one, other) => other.much - one.much)
    .slice(0, mostNamed)
    .map(({ name }) => name);
}
