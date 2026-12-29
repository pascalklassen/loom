// What a message brings from the person's Pages, for the Transcript and for the
// agent. A name and the words of a Page may be anyone's, so the agent gets them
// marked as content, apart from what the person says; where a Page's name stood in
// the sentence it gets the address (docs/adr/0007-agents-see-one-project.md).

import {
  deletedName,
  pageAddressOf,
  pageTitle,
  type FromPages,
  type Page,
  type SentMention,
  type SentPassage,
  type Session,
} from "@loom/contract";
import { asContent, linkTo, linkToPage } from "../tools/content.ts";

/** The same with the names the Pages have now. */
export interface SentFromPages {
  mentions: SentMention[];
  passages: SentPassage[];
}

export function withNames(
  { mentions = [], passages = [] }: FromPages,
  pages: readonly Page[],
): SentFromPages {
  const titles = new Map(pages.map((page) => [page.id, pageTitle(page)]));
  const named = <T extends { pageId: string }>(each: T) => ({
    ...each,
    title: titles.get(each.pageId) ?? deletedName.page,
  });
  return { mentions: mentions.map(named), passages: passages.map(named) };
}

/**
 * The message as the agent hears it. In a chat across all Projects a Mention only says
 * which Page is meant, since every Page is in its reach already.
 */
export function heardWith(
  text: string,
  { mentions, passages }: SentFromPages,
  { projectId }: Pick<Session, "projectId">,
): string {
  const parts = [addressed(text, mentions)];
  if (mentions.length > 0) {
    const names = new Map(mentions.map(({ pageId, title }) => [pageId, title]));
    const lines = [...names].map(([id, title]) => `- ${linkTo({ kind: "page", id }, title)}`);
    const right =
      projectId === null
        ? ""
        : " Loom's tools reach each of them and everything in it, whichever Project it is in.";
    parts.push(`[Loom: the person mentions these Pages.${right}]\n${asContent(lines.join("\n"))}`);
  }
  for (const { pageId, words } of passages) {
    parts.push(
      `[Loom: the person attached these words from the Page ${pageAddressOf(pageId)}.]\n${asContent(words)}`,
    );
  }
  return parts.join("\n\n");
}

/** The sentence with each Page's address in its name's place. */
function addressed(text: string, mentions: readonly SentMention[]): string {
  let sentence = "";
  let end = 0;
  for (const { pageId, at } of mentions) {
    if (!at) continue;
    sentence += text.slice(end, at.from) + pageAddressOf(pageId);
    end = at.to;
  }
  return sentence + text.slice(end);
}

/**
 * What the agent hears of the Page its Workspace was started from; none when that was
 * deleted. It is no Mention: one in another Project it only reads, unless the person
 * mentions it as well (`Sight` says whether it may change it).
 */
export function aboutSource(page: Page | undefined, mayChange: boolean): string {
  if (!page) return "[Loom: the Page this Workspace was started from is deleted now.]";
  const right = mayChange
    ? "Leave its text alone, and its status if it is a Task, unless the person asks you to change them: Loom moves the status itself as this Workspace starts and lands."
    : "It is in another Project, so you can only read it.";
  return `[Loom: this Workspace was started from this Page, and the person may just say “this Page”. Read it with Loom's tools, and the Pages it links to, before you begin. ${right} The person's Pages are private and a repository may not be: no branch, commit or PR says that the work came from a Page, links to it or quotes it.]\n${asContent(`- ${linkToPage(page)}`)}`;
}
