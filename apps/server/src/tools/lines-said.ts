// What the lines of a file said when an agent linked them: kept with the link, so that
// they are found again once they have moved. The person's own links get it in the
// browser (apps/web/src/pages/lines-said.ts). The agent isn't told any of it.

import { isDeepStrictEqual } from "node:util";
import { linkAddressOf, type LinesSaid } from "@loom/contract";
import { fileLinksIn, type FileLinkIn } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import { linkKey } from "../files/files-now.ts";
import { PageError } from "../pages/page-error.ts";
import { inOneGo, type SessionTools } from "./session-tools.ts";

/** The links to the same lines in a text, by their address. */
const linesLinkedIn = (doc: Node): Map<string, FileLinkIn[]> =>
  Map.groupBy(
    fileLinksIn(doc).filter(({ to }) => to.lines),
    ({ to }) => linkAddressOf(to),
  );

/** What is still to be found out about a Page: the links to lines that came into it, and what they say. */
class NewLinks {
  readonly #before: Map<string, FileLinkIn[]>;

  constructor(before: Node | null) {
    this.#before = before ? linesLinkedIn(before) : new Map();
  }

  /**
   * Those without words. `had` is what one keeps that stood there already, however the
   * agent wrote it anew; it is absent where the Page has more to this address than
   * before, as nothing says then which one is new.
   */
  in(doc: Node): (FileLinkIn & { had?: LinesSaid | null })[] {
    return [...linesLinkedIn(doc)].flatMap(([address, links]) => {
      const unsaid = links.filter(({ words }) => !words);
      const before = this.#before.get(address) ?? [];
      if (links.length > before.length) return unsaid;
      const left = before.map(({ words }) => words);
      for (const { words } of links) if (words) removeOne(left, words);
      return unsaid.map((link, index) => ({ ...link, had: left[index] ?? null }));
    });
  }
}

function removeOne<T>(list: T[], item: T): void {
  const at = list.findIndex((each) => isDeepStrictEqual(each, item));
  if (at !== -1) list.splice(at, 1);
}

/**
 * Adds to the links that just came into these Pages what their lines say. `before` has
 * each Page's text as it was, or null for a new one. The change is made by now: whatever
 * goes wrong here, it doesn't fail, or the agent would make it again.
 */
export async function rememberLines(
  tools: SessionTools,
  before: ReadonlyMap<string, Node | null>,
): Promise<void> {
  const { sight, pages } = tools;
  try {
    const found = await Promise.all(
      [...before].map(async ([pageId, was]) => {
        const links = new NewLinks(was);
        const asked = links.in(pages.read(pageId)).filter(({ had }) => had === undefined);
        return { pageId, links, files: await sight.filesNow(asked) };
      }),
    );
    const steps = () =>
      found.map(({ pageId, links, files }) => {
        const text = new Transform(pages.read(pageId));
        for (const { to, at, had } of links.in(text.doc)) {
          const said = had === undefined ? files.get(linkKey(to))?.words : had;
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
    if (error instanceof PageError) return;
    console.error("[tools] remembering what linked lines say:", error);
  }
}
