// Claude's search for a photo on Pexels, for a Page's cover. The words leave this computer,
// so the permission mode decides about each call as it does about a search of the web
// (docs/adr/0007-agents-see-one-project.md).

import type { PhotoTrouble } from "@loom/contract";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { asMaterial, oneLine } from "./content.ts";
import type { SessionTools } from "./session-tools.ts";

/** Each is a picture that Claude looks at. */
const atOnce = 8;

const why: Record<PhotoTrouble, string> = {
  "no-key":
    "Loom has no key for Pexels yet. The person gets one for free at https://www.pexels.com/api/ and puts it in under Settings, Photos. Until then a cover can be a gradient or a picture of theirs.",
  "wrong-key":
    "Pexels doesn't take the key Loom has. The person can put in another under Settings, Photos.",
  "too-often": "Pexels takes no more searches for now; it counts them by the hour.",
  "not-reached": "Pexels can't be reached right now.",
};

export function findPhotosTool({
  photos,
}: {
  photos: NonNullable<SessionTools["photos"]>;
}): AgentTool {
  return loomTool("find_photos", {
    description: `Looks for photos on Pexels, a site of free ones, for the cover of a Page: up to ${atOnce} at once, each with its number and a small picture. Look at them, pick the one that suits the Page and stays calm behind an icon, and give its number to create or edit as the cover's \`photo\`. Loom then keeps its own copy and says beside it who took it. Search in English, for what the photo shows, never with words from the person's Pages that say something about them: they go to Pexels. Only when a photo is wanted; a \`gradient\` needs no search.`,
    readOnly: true,
    asks: true,
    run: async ({ words, color, page = 1 }) => {
      const found = await photos.search({
        words: words.trim(),
        colour: color,
        locale: "en-US",
        page,
        count: atOnce,
      });
      if ("trouble" in found) throw new ToolRefusal(why[found.trouble]);
      const small = await Promise.all(found.photos.map(({ id }) => photos.small(id)));
      // The agent tells them apart by their order, so one without its picture isn't named.
      const shown = found.photos.flatMap((photo, index) => {
        const picture = small[index];
        return picture ? [{ photo, picture }] : [];
      });
      if (shown.length === 0) {
        throw new ToolRefusal(
          found.photos.length === 0
            ? "Pexels has no photo for these words. Try fewer or plainer ones."
            : why["not-reached"],
        );
      }
      const lines = shown.map(
        ({ photo: { id, shows, by, colour } }) =>
          `- ${id}: ${oneLine(shows) || "no description"}, by ${oneLine(by.name)}${colour ? `, mostly ${colour}` : ""}`,
      );
      const { rule, text } = asMaterial("photos", lines.join("\n"));
      return {
        text: `The photos by their numbers, in the order of the pictures below.${found.more ? ` There are more with \`page\` ${page + 1}.` : ""} ${rule}\n${text}`,
        images: shown.map(({ picture: { type, bytes } }) => ({
          mediaType: type as "image/jpeg",
          data: bytes.toString("base64"),
        })),
      };
    },
  });
}
