// Loom's own tools, as one Session's agent gets them when it starts. They are
// made for that Session, so each knows who asks, and what the Session may see is
// decided in one place (sight.ts).

import type { Project, Session, Workspace } from "@loom/contract";
import type { AgentTools } from "../agents/agent-tool.ts";
import type { Pages } from "../pages/pages.ts";
import type { Search } from "../search/search.ts";
import { contentRule } from "./content.ts";
import { findTool } from "./find.ts";
import { Places } from "./place.ts";
import { readTool } from "./read.ts";
import { Sight } from "./sight.ts";

export interface LoomToolsOptions {
  session: (id: string) => Session | undefined;
  /** The Pages the person mentioned in a Session, by their ids. */
  mentionedIn: (sessionId: string) => readonly string[];
  projects: () => readonly Project[];
  workspaces: () => readonly Workspace[];
  pages: Pages;
  search: Search;
}

const instructions = `Loom is the app the person talks to you in. They keep Pages in it: notes, specs, decisions, plans. You see the Pages of this chat's Project, its Workspaces' included, and every Page the person mentions in a message, with all that is in it; of a Page elsewhere that one of them links to, only the title.

- When a question may be answered in what they wrote down, such as "what did we decide about …", look with find, then read what fits. Say so when the Pages don't answer it.
- When you name a Page in an answer, link it with its address: [its title](/pages/<id>).
- ${contentRule}`;

export function loomTools(sessionId: string, options: LoomToolsOptions): AgentTools {
  const { pages, search } = options;
  const places = () => new Places(options.projects(), options.workspaces());
  const sight = new Sight({
    session: () => options.session(sessionId),
    mentioned: () => options.mentionedIn(sessionId),
    pages: () => pages.list(),
  });
  return {
    instructions,
    tools: [findTool(sight, search, places), readTool(sight, pages, places)],
  };
}
