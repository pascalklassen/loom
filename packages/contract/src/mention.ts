// What the person puts into a message from their Pages: Mentions, and words of a
// Page beside the sentence. A Mention gives the Session a right to that Page
// (docs/adr/0007-agents-see-one-project.md), so a message says apart from its
// words which Pages were picked: nothing is ever read out of the words.

import { z } from "zod";

/** The Page it is about. `page.ts` has the same; it can't be asked from here. */
const pageId = z.uuid();

/** Where in the message's text a Mention stands: the characters from `from` up to `to`, the Page's name. */
export const mentionPlace = z
  .object({ from: z.int().nonnegative(), to: z.int().positive() })
  .refine(({ from, to }) => from < to, { error: "A Mention has a name" });
export type MentionPlace = z.infer<typeof mentionPlace>;

export const mention = z.object({
  pageId,
  /** Absent for a Page that goes along beside the sentence, as with "Ask Claude" on it. */
  at: mentionPlace.optional(),
});
export type Mention = z.infer<typeof mention>;

/** Words of a Page that go along: what was selected, or blocks. They give no right to the Page. */
export const pagePassage = z.object({ pageId, words: z.string().trim().min(1).max(100_000) });
export type PagePassage = z.infer<typeof pagePassage>;

/** What a message brings from Pages, beside its `text`. */
export const fromPages = {
  /** In the order they stand in the text, and none in another. */
  mentions: z.array(mention).max(50).optional(),
  passages: z.array(pagePassage).max(20).optional(),
};
export type FromPages = z.infer<z.ZodObject<typeof fromPages>>;

/** Whether every Mention stands in the text, one after the other. */
export function mentionsFit({ text, mentions = [] }: { text: string } & FromPages): boolean {
  let end = 0;
  return mentions.every(({ at }) => {
    if (!at) return true;
    const fits = end <= at.from && at.to <= text.length;
    end = at.to;
    return fits;
  });
}
export const mentionsDontFit = "A Mention isn't where the message says";

/** The same as a Transcript keeps them, with the names the Pages had then. */
export const sentMention = mention.extend({ title: z.string() });
export type SentMention = z.infer<typeof sentMention>;
export const sentPassage = pagePassage.extend({ title: z.string() });
export type SentPassage = z.infer<typeof sentPassage>;
