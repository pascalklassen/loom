// Claude's Edit: passages, a title or an icon of Pages, never a whole Page. What
// was changed since the Session read it isn't written over: the call is refused,
// and the agent reads again.

import { pagesAtOnce, type LoomToolInput, type Page, type ToolPageChange } from "@loom/contract";
import { pageFormat } from "@loom/pages";
import { addAtEnd, PassageError, replacePassage, type NotReplaced } from "@loom/pages/passages";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { TogetherPages } from "../pages/pages.ts";
import { iconIn } from "./icon.ts";
import { aboutFiles, placed } from "./placed.ts";
import type { KnownPage } from "./known-pages.ts";
import {
  answered,
  asTitle,
  inOneGo,
  named,
  part,
  refuseUnseenLinks,
  type Done,
  type SessionTools,
} from "./session-tools.ts";

type Asked = LoomToolInput<"edit">["edits"][number];
type Edited = Extract<ToolPageChange, { type: "edited" }>;

export function editTool(tools: SessionTools): AgentTool {
  const { sight, known, wroteOn } = tools;
  return loomTool("edit", {
    description: `Changes Pages: passages of their text, their title, their icon; up to ${pagesAtOnce} in one call, all of them or none. Read a Page before you change it. Replace only the words that change, not the Page: the person may be writing in it, and it is refused where they have changed the passage since you read it. ${aboutFiles} It doesn't ask the person first; they see the change at once and find it in the Page's history.`,
    readOnly: false,
    run: async ({ edits: given }) => {
      const texts = await placed(
        tools,
        given.flatMap(({ passages = [] }, index) =>
          passages.map((passage) => ({ about: `Page ${index + 1} of these`, text: passage.new })),
        ),
      );
      const edits = given.map((each) =>
        each.passages
          ? { ...each, passages: each.passages.map((one) => ({ ...one, new: texts.shift()! })) }
          : each,
      );
      /** What the Session knows once all of this is done. */
      const learnt = new Map<string, KnownPage>();
      const done = inOneGo(tools, (pages) =>
        edits.map((asked, index): Done => {
          const page = part(`Page ${index + 1} of these`, () => sight.pageToChange(asked.page));
          return part(named(page), () => {
            const knows = learnt.get(page.id) ?? known.get(page.id);
            if (!knows) throw new ToolRefusal("Read this Page first.");
            const { change, knows: after } = edit(tools, pages, page, asked, knows);
            learnt.set(page.id, after);
            return { page: { ...page, title: after.title }, change };
          });
        }),
      );
      for (const [pageId, knows] of learnt) known.set(pageId, knows);
      wroteOn([...learnt.keys()]);
      return answered("Changed.", done);
    },
  });
}

function edit(
  { sight, pages: kept }: SessionTools,
  pages: TogetherPages,
  page: Page,
  { title: given, icon: givenIcon, passages = [] }: Asked,
  knows: KnownPage,
): { change: Edited; knows: KnownPage } {
  if (given === undefined && givenIcon === undefined && passages.length === 0) {
    throw new ToolRefusal("Say what to change: `passages`, `title` or `icon`.");
  }
  const change: Edited = { type: "edited", passages: [], format: pageFormat };
  let { title, text } = knows;
  if (given !== undefined) {
    if (page.title !== title) {
      throw new ToolRefusal("Its title was changed since you read it. Read it again.");
    }
    title = asTitle(given);
    if (title !== page.title) {
      pages.retitle(page.id, title);
      change.title = { from: page.title, to: title };
    }
  }
  if (givenIcon !== undefined) {
    const icon = iconIn(givenIcon);
    if (icon !== page.icon) {
      pages.setIcon(page.id, icon);
      change.icon = { from: page.icon, to: icon };
    }
  }
  const before = kept.read(page.id);
  let now = before;
  for (const [index, passage] of passages.entries()) {
    const which = passages.length > 1 ? `Passage ${index + 1}: ` : "";
    const did = passageOf(now, text, passage, which);
    refuseUnseenLinks(sight, did.after, before);
    pages.write(page.id, did.steps);
    now = did.after;
    text = did.text;
    if (did.steps.length > 0) change.passages.push({ before: did.before, after: did.came });
  }
  return { change, knows: { title, text } };
}

function passageOf(
  now: Node,
  known: Node | null,
  { old, new: words }: { old?: string | undefined; new: string },
  which: string,
) {
  if (!old?.trim()) {
    if (!words.trim()) throw new ToolRefusal(`${which}Say what to add in \`new\`.`);
    const { shown, steps, after } = addAtEnd(now, words);
    return { ...shown, steps, after, text: known && addAtEnd(known, words).after };
  }
  if (known === null) throw new ToolRefusal("Read this Page first.");
  try {
    const { now: did, known: text } = replacePassage(known, now, { old, new: words });
    return { ...did.shown, steps: did.steps, after: did.after, text };
  } catch (error) {
    if (error instanceof PassageError) throw new ToolRefusal(which + why[error.why]);
    throw error;
  }
}

const why: Record<NotReplaced, string> = {
  missing:
    "The Page didn't have these words when you read it. Give them as read does, or read it again. What a link to a Page says is that Page's title, and changes only with it.",
  several: "These words stand there more than once. Take in more of what is around them.",
  changed: "This passage was changed since you read it. Read the Page again, then change it.",
  unsayable:
    "This passage can't be changed as Markdown: it is in a table with merged cells, say. Take less of the Page into it, or leave it to the person.",
};
