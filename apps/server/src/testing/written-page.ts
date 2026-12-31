// Test helper: a Page with a title and text, there at once, for a test that isn't
// about writing (that is page-window.ts).

import type { LinkTarget, Page, PagePlace } from "@loom/contract";
import { emptyPage, linkNode, pageSchema, readPage, type PageDoc } from "@loom/pages";
import { Transform } from "@tiptap/pm/transform";
import type { WsClient } from "./ws-client.ts";

/** One block of a Page's text, as JSON. */
export type Block = NonNullable<PageDoc["content"]>[number];

export const line = (text: string): Block => ({
  type: "paragraph",
  ...(text === "" ? {} : { content: [{ type: "text", text }] }),
});

const looking = (marks: string[]) =>
  marks.length === 0 ? {} : { marks: marks.map((type) => ({ type })) };
/** Words that look some way, "bold" say, and a link to a Page: what `lineOf` takes. */
export const styled = (text: string, ...marks: string[]): Block => ({
  type: "text",
  ...looking(marks),
  text,
});
export const linkTo = (id: string, ...marks: string[]): Block => ({
  type: "pageLink",
  attrs: { id, part: null },
  ...looking(marks),
});
/** A link to anything a Page can link to. */
export const linkOf = (to: LinkTarget): Block => linkNode(pageSchema, to).toJSON() as Block;
export const lineOf = (...content: Block[]): Block => ({ type: "paragraph", content });

/** Makes a Page directly in a Project unless `place` says otherwise; a line of text is a paragraph. */
export async function writtenPage(
  { client }: WsClient,
  place: Pick<PagePlace, "projectId"> & Partial<PagePlace>,
  title: string,
  blocks: readonly (string | Block)[] = [],
): Promise<Page> {
  const page = await client.page.create({ workspaceId: null, parentId: null, ...place, title });
  if (blocks.length === 0) return page;
  const empty = readPage(emptyPage());
  const content = blocks.map((each) => (typeof each === "string" ? line(each) : each));
  const doc = readPage({ type: "doc", content });
  const { steps } = new Transform(empty).replaceWith(0, empty.content.size, doc.content);
  const { accepted } = await client.page.write({
    pageId: page.id,
    client: "test",
    version: 0,
    steps: steps.map((step) => step.toJSON() as { stepType: string }),
  });
  if (!accepted) throw new Error(`The Page ${page.id} had text already`);
  return page;
}
