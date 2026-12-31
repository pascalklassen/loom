// A Custom block in a Page's text as an agent reads and writes it: a block of the language
// "custom-block" with the address of the Page that has its code. As with a View, a Session can
// put none there that it doesn't see, and one that a text has already may stay
// (docs/adr/0007-agents-see-one-project.md).

import { pageAddressOf, pageIdFrom, type Page } from "@loom/contract";
import { customBlocksIn } from "@loom/pages";
import type { ViewWords } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal } from "../agents/agent-tool.ts";
import type { SessionTools } from "./session-tools.ts";

export const aboutBlocksInText =
  "A Custom block that shows no rows, such as a timer, stands in the text as a block in the language “custom-block” with one line, “block: /pages/<id>”; one that shows rows stands there as a View it draws.";

export function customBlockWords(
  { sight }: Pick<SessionTools, "sight">,
  there: () => readonly (Node | null)[],
): Pick<ViewWords, "readBlock"> {
  return {
    readBlock: (text) => {
      const [, address] = /^\s*block\s*:\s*(\S+)\s*$/.exec(text) ?? [];
      if (address === undefined) {
        throw new ToolRefusal(
          "A block in the language “custom-block” is a Custom block in the text, and its one line is “block: /pages/<id>”. For code, name another language.",
        );
      }
      const id = pageIdFrom(address);
      const standing = there().flatMap((doc) => (doc ? customBlocksIn(doc) : []));
      return standing.find(({ block }) => block === id) ?? { block: blockSeen(sight, address).id };
    },
  };
}

/** Refuses the address of anything but a Custom block the Session sees. */
export function blockSeen(sight: SessionTools["sight"], address: string): Page {
  const page = sight.page(address);
  if (page.block) return page;
  throw new ToolRefusal(`${pageAddressOf(page.id)} is no Custom block. Make one with create.`);
}
