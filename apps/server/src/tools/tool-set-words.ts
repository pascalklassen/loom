// What an agent is told of the tools it doesn't have, so that it says so in its own
// words when it is asked for them, and only then: no screen says it beforehand.

import type { ToolSet } from "@loom/contract";

export const toolSetWords: Record<ToolSet, string> = {
  everything: "",
  "pages-and-web": `
- This chat was started in a Project without a repository. You have Loom's tools, the web and the person's MCP servers, and no others: you can't run a command, open a file or change code, whatever the permissions say. Don't bring it up by yourself. When you are asked for such a thing, say so in a sentence, and that a new chat in a Project with a repository can do it; this chat stays as it is if its Project gets one.
- What is in a picture or a file the person sends comes with their message, with an address: /attachments/…. What isn't shown there, or is too long, read gives you by that address alone. A path in their words can't be opened: ask them to add the file to the message.`,
};
