// What the lines of a file said when an agent linked them: kept with the link, so that
// they are found again once they have moved. The person's own links get it in the
// browser (apps/web/src/pages/lines-said.ts). The agent isn't told any of it.

import { linkAddressOf } from "@loom/contract";
import { fileLinksIn } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import { PageError } from "../pages/page-error.ts";
import { inOneGo, type SessionTools } from "./session-tools.ts";

const unsaid = (doc: Node) => fileLinksIn(doc).filter(({ to, words }) => to.lines && !words);

/**
 * Adds to the links that just came into these Pages what their lines say. `before` has
 * each Page's text as it was, or null for a new one: a link that stood there already
 * keeps what it had, however the agent wrote it anew.
 */
export async function rememberLines(
  tools: SessionTools,
  before: ReadonlyMap<string, Node | null>,
): Promise<void> {
  const { sight, pages } = tools;
  try {
    const found = await Promise.all(
      [...before].map(async ([pageId, was]) => {
        const had = new Map<string, string | null>();
        for (const { to, words } of was ? fileLinksIn(was) : []) had.set(linkAddressOf(to), words);
        const links = unsaid(pages.read(pageId));
        const files = await sight.filesNow(links.filter(({ to }) => !had.has(linkAddressOf(to))));
        const said = new Map([...files].map(([address, { words }]) => [address, words]));
        return [pageId, new Map([...had, ...said])] as const;
      }),
    );
    const steps = () =>
      found.map(([pageId, words]) => {
        const text = new Transform(pages.read(pageId));
        for (const { to, at } of unsaid(text.doc)) {
          const said = words.get(linkAddressOf(to));
          if (said) text.setNodeAttribute(at, "words", said);
        }
        return [pageId, text.steps] as const;
      });
    if (steps().every(([, { length }]) => length === 0)) return;
    inOneGo(tools, (together) => {
      for (const [pageId, each] of steps()) together.write(pageId, each);
    });
  } catch (error) {
    // Deleted meanwhile, or its Workspace closed: then nothing is left to remember.
    if (!(error instanceof PageError)) throw error;
  }
}
