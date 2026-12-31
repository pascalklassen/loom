// Claude's Delete: puts Pages into the Trash. Nothing of Loom's lets an agent
// delete for good, empty the Trash or remove a Project
// (docs/adr/0007-agents-see-one-project.md).

import { pageAddressOf, pagesAtOnce, pagesUnder, pageTitle } from "@loom/contract";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { answered, part, type Done, type SessionTools } from "./session-tools.ts";

export function deleteTool({ sight, trash, by }: SessionTools): AgentTool {
  return loomTool("delete", {
    description: `Puts Pages into the Trash, each with everything inside it, up to ${pagesAtOnce} in one call: all of them or none. The person can restore them; you can't. It doesn't ask the person first.`,
    readOnly: false,
    run: ({ pages: addresses }) => {
      const seen = sight.pages();
      const pages = new Map(
        addresses.map((address, index) => {
          const page = part(`Page ${index + 1} of these`, () => {
            const asked = sight.pageToChange(address);
            const locked = [asked, ...pagesUnder(seen, asked.id)].find((each) => each.locked);
            if (locked) {
              throw new ToolRefusal(
                `${pageAddressOf(locked.id)} (${pageTitle(locked)}) is locked, so only the person can delete it.`,
              );
            }
            return asked;
          });
          return [page.id, page];
        }),
      );
      const done = [...pages.values()].map((page): Done => ({
        page,
        change: { type: "deleted", along: pagesUnder(seen, page.id).length },
      }));
      part("These Pages", () => trash.removePages([...pages.keys()], by()));
      return answered("In the Trash now.", done, seen);
    },
  });
}
