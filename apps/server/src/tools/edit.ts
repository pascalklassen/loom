// Claude's Edit: passages, a title or an icon of Pages, never a whole Page. What
// was changed since the Session read it isn't written over: the call is refused,
// and the agent reads again.

import {
  isTemplate,
  pagesAtOnce,
  type LoomToolInput,
  type Page,
  type ToolPageChange,
} from "@loom/contract";
import { sameValue } from "@loom/databases";
import { pageFormat } from "@loom/pages";
import type { ViewWords } from "@loom/pages/markdown";
import { addAtEnd, PassageError, replacePassage, type NotReplaced } from "@loom/pages/passages";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { TogetherPages } from "../pages/pages.ts";
import { iconIn } from "./icon.ts";
import { aboutFiles, placed } from "./placed.ts";
import type { KnownPage } from "./known-pages.ts";
import { rememberLines } from "./lines-said.ts";
import { changeForChat, setupAround, valuesGiven } from "./row-values.ts";
import {
  answered,
  asTitle,
  inOneGo,
  named,
  part,
  refuseUnseenLinks,
  titlesFor,
  type Done,
  type SessionTools,
} from "./session-tools.ts";
import { titleTold } from "./template-titles.ts";
import { aboutViews, refuseUnseenViews, viewWords } from "./views-in-text.ts";

type Asked = LoomToolInput<"edit">["edits"][number];
type Edited = Extract<ToolPageChange, { type: "edited" }>;

export function editTool(tools: SessionTools): AgentTool {
  const { sight, known, wroteOn } = tools;
  return loomTool("edit", {
    description: `Changes Pages: passages of their text, their title, their icon, and the values of rows; up to ${pagesAtOnce} in one call, all of them or none. Read a Page before you change it. Replace only the words that change, not the Page: the person may be writing in it, and it is refused where they have changed the passage since you read it. ${aboutFiles} ${aboutViews} It doesn't ask the person first; they see the change at once and find it in the Page's history.`,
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
      const before = new Map<string, Node>();
      /** What the Session knows once all of this is done. */
      const learnt = new Map<string, KnownPage>();
      const done = inOneGo(tools, (pages) =>
        edits.map((asked, index): Done => {
          const page = part(`Page ${index + 1} of these`, () => sight.pageToChange(asked.page));
          return part(named(page), () => {
            const knows = learnt.get(page.id) ?? known.get(page.id);
            if (!knows) throw new ToolRefusal("Read this Page first.");
            if (!before.has(page.id)) before.set(page.id, tools.pages.read(page.id));
            const { change, knows: after } = edit(tools, pages, page, asked, knows);
            learnt.set(page.id, after);
            const now = { ...page, title: after.title };
            const titled = asked.title === undefined ? undefined : titleTold(tools, now);
            return { page: now, change, ...(titled ? { about: `. ${titled}` } : {}) };
          });
        }),
      );
      for (const [pageId, knows] of learnt) known.set(pageId, knows);
      wroteOn([...learnt.keys()]);
      await rememberLines(tools, before);
      return answered("Changed.", done, sight.pages());
    },
  });
}

function edit(
  tools: SessionTools,
  pages: TogetherPages,
  page: Page,
  { title: given, icon: givenIcon, values = {}, passages = [] }: Asked,
  knows: KnownPage,
): { change: Edited; knows: KnownPage } {
  const { sight, pages: kept, databases, today } = tools;
  const names = Object.keys(values);
  if (given === undefined && givenIcon === undefined && !passages.length && !names.length) {
    throw new ToolRefusal("Say what to change: `passages`, `title`, `icon` or `values`.");
  }
  if (page.database && passages.length > 0) {
    throw new ToolRefusal(
      "A Database has no text of its own. Its title and icon can be changed here, and each of its rows.",
    );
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
  const knownValues = new Map(knows.values);
  if (names.length > 0) {
    const setup = setupAround(databases, page);
    if (!setup) throw new ToolRefusal("Only a row, a Page directly in a Database, has values.");
    const held = databases.values(page.id);
    const changed: Edited["values"] = [];
    const reading = { today: today(), sight, held, ofTemplate: isTemplate(page) };
    for (const { property, value } of valuesGiven(setup, values, reading)) {
      const { id } = property;
      const was = held[id] ?? null;
      if (!knownValues.has(id)) {
        throw new ToolRefusal("Read this Page first, or its Database, to know what it holds.");
      }
      if (!sameValue(knownValues.get(id) ?? null, was)) {
        throw new ToolRefusal(
          "One of these values was changed since you read it. Read the Page again.",
        );
      }
      knownValues.set(id, value);
      if (sameValue(value, was)) continue;
      pages.setValue(page.id, id, value);
      changed.push(changeForChat(property, was, value, titlesFor(tools)));
    }
    if (changed.length > 0) change.values = changed;
  }
  if (passages.length === 0)
    return { change, knows: { ...knows, title, text, values: knownValues } };
  const before = kept.read(page.id);
  let now = before;
  const views = viewWords(tools, () => [now, text]);
  for (const [index, passage] of passages.entries()) {
    const which = passages.length > 1 ? `Passage ${index + 1}: ` : "";
    const did = passageOf({ now, known: text, views }, passage, which);
    refuseUnseenLinks(sight, did.after, before);
    refuseUnseenViews(tools, did.after, before);
    pages.write(page.id, did.steps);
    now = did.after;
    text = did.text;
    if (did.steps.length > 0) change.passages.push({ before: did.before, after: did.came });
  }
  return { change, knows: { ...knows, title, text, values: knownValues } };
}

function passageOf(
  { now, known, views }: { now: Node; known: Node | null; views: ViewWords },
  { old, new: words }: { old?: string | undefined; new: string },
  which: string,
) {
  if (!old?.trim()) {
    if (!words.trim()) throw new ToolRefusal(`${which}Say what to add in \`new\`.`);
    const { shown, steps, after } = addAtEnd(now, words, views);
    return { ...shown, steps, after, text: known && addAtEnd(known, words, views).after };
  }
  if (known === null) throw new ToolRefusal("Read this Page first.");
  try {
    const { now: did, known: text } = replacePassage(known, now, { old, new: words }, views);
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
