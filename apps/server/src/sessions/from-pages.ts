// What a message brings from the person's Pages, for the Transcript and for the
// agent. A name and the words of a Page may be anyone's, so the agent gets them
// marked as content, apart from what the person says; where a Page's name stood in
// the sentence it gets the address (docs/adr/0007-agents-see-one-project.md).

import {
  pageAddressOf,
  pageTitle,
  type FromPages,
  type Page,
  type SentMention,
  type SentPassage,
  type Session,
} from "@loom/contract";
import { asContent, linkTo } from "../tools/content.ts";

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
    title: titles.get(each.pageId) ?? "Deleted Page",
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
