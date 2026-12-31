// Claude's Edit: passages, a title, an icon and the look of Pages, never a whole Page. What
// was changed since the Session read it isn't written over: the call is refused,
// and the agent reads again.

import { isDeepStrictEqual } from "node:util";
import {
  isTemplate,
  pagesAtOnce,
  type LoomToolInput,
  partOf,
  type Page,
  type StoredValue,
  type StyleEdit,
  type ToolPageChange,
  withStylePart,
} from "@loom/contract";
import { oneCalled, propertiesOf, sameValue } from "@loom/databases";
import { pageFormat } from "@loom/pages";
import type { ViewWords } from "@loom/pages/markdown";
import { addAtEnd, PassageError, replacePassage, type NotReplaced } from "@loom/pages/passages";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { TogetherPages } from "../pages/pages.ts";
import { asContent, linkToPage, neverToTest } from "./content.ts";
import { coverForAgent, coverFrom, coversBrought, type ReadyCover } from "./cover.ts";
import { iconIn } from "./icon.ts";
import { aboutEmbeds, aboutFiles, filesPlaced, placed } from "./placed.ts";
import type { KnownPage } from "./known-pages.ts";
import { rememberLines } from "./lines-said.ts";
import {
  asTemplate,
  changeForChat,
  isWhole,
  knownValues,
  linksSeen,
  setupAround,
  followsTold,
  valuesGiven,
  valuesInLine,
} from "./row-values.ts";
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
import { lookFirst } from "./look-at-page.ts";
import { looksMissing, partsFrom, styleForAgent } from "./page-look.ts";
import { titleTold } from "./template-titles.ts";
import { aboutViews, areOfView, refuseUnseenViews, viewWords } from "./views-in-text.ts";

type Asked = Omit<LoomToolInput<"edit">["edits"][number], "cover"> & {
  cover?: ReadyCover | null | undefined;
};
type Edited = Extract<ToolPageChange, { type: "edited" }>;

export function editTool(tools: SessionTools): AgentTool {
  const { sight, known, wroteOn } = tools;
  return loomTool("edit", {
    description: `Changes Pages: passages of their text, their title, their icon, their cover and style, and the values of rows; up to ${pagesAtOnce} in one call, all of them or none. Read a Page before you change it. Replace only the words that change, not the Page: the person may be writing in it, and it is refused where they have changed the passage since you read it. ${aboutFiles} ${aboutEmbeds} ${aboutViews} ${neverToTest} It doesn't ask the person first; they see the change at once and find it in the Page's history.`,
    readOnly: false,
    run: async ({ edits: given }) => {
      const texts = await placed(
        tools,
        given.flatMap(({ passages = [] }, index) =>
          passages.map((passage) => ({ about: `Page ${index + 1} of these`, text: passage.new })),
        ),
      );
      const covers = await coversBrought(
        tools,
        given.map(({ cover }, index) => ({ about: `Page ${index + 1} of these`, cover })),
      );
      const values = await filesPlaced(
        tools,
        given.map((each, index) => ({
          about: `Page ${index + 1} of these`,
          values: each.values,
          row: () => {
            const page = sight.pageToChange(each.page);
            return { page, setup: setupAround(tools.databases, page) };
          },
        })),
      );
      const edits = given.map((each, index) => ({
        ...each,
        values: values[index],
        passages: each.passages?.map((one) => ({ ...one, new: texts.shift()! })),
        cover: covers[index],
      }));
      refuseUnread(tools, edits);
      const before = new Map<string, Node>();
      /** What the Session knows once all of this is done. */
      const learnt = new Map<string, KnownPage>();
      const { done, along } = inOneGo(tools, (pages) => {
        const all = edits.map((asked, index): Done => {
          const page = part(`Page ${index + 1} of these`, () => sight.pageToChange(asked.page));
          return part(named(page), () => {
            const knows = learnt.get(page.id) ?? known.get(page.id)!;
            if (!before.has(page.id)) before.set(page.id, tools.pages.read(page.id));
            const { change, knows: after, days } = edit(tools, pages, page, asked, knows);
            learnt.set(page.id, after);
            const now = { ...page, title: after.title };
            const titled = asked.title === undefined ? undefined : titleTold(tools, now);
            const about = [titled, days].filter(Boolean).map((each) => `. ${each}`);
            return { page: now, change, ...(about.length > 0 ? { about: about.join("") } : {}) };
          });
        });
        return { done: all, along: pages.moveAlong() };
      });
      for (const [pageId, knows] of learnt) known.set(pageId, knows);
      wroteOn([...learnt.keys()]);
      await rememberLines(tools, before);
      const restyled = edits.some(({ cover, style }) => cover || style);
      const did = `Changed.${restyled ? lookFirst(tools) : ""}${alongTold(tools, along)}`;
      return answered(did, done, sight.pages());
    },
  });
}

/** That rows which wait for what was changed moved on by themselves; "" where none did. */
function alongTold({ sight }: SessionTools, along: readonly string[]): string {
  if (along.length === 0) return "";
  const seen = sight.pages().filter(({ id }) => along.includes(id));
  const which = seen.map((page) => linkToPage(page)).join(", ");
  const rows = along.length === 1 ? "1 row that waits" : `${along.length} rows that wait`;
  return ` Loom moved ${rows} for these to later days, so that none begins too early${which && `: ${asContent(which)}`}`;
}

/**
 * Refuses a call about Pages the agent hasn't read, all of them at once. A row that only
 * gets values, and a Page that gets a title, an icon or a cover, is told right here as it is now,
 * so that the same call can follow if it is still right.
 */
function refuseUnread({ sight, known, databases }: SessionTools, edits: readonly Asked[]): void {
  const toRead = new Map<string, Page>();
  const told = new Map<string, Page>();
  for (const [index, { page: address, passages = [], values = {} }] of edits.entries()) {
    const page = part(`Page ${index + 1} of these`, () => sight.pageToChange(address));
    const knows = known.get(page.id);
    const setup = setupAround(databases, page);
    const held = setup ? databases.values(page.id) : {};
    const unknown = Object.keys(values).flatMap((name) => {
      const property = setup && oneCalled(propertiesOf(setup), name);
      return property && !knows?.values?.has(property.id) ? property : [];
    });
    const isInText = passages.some(({ old }) => old?.trim());
    const isLong = unknown.some((property) => !isWhole(property, held[property.id] ?? null));
    if ((isInText && !knows?.text) || isLong) toRead.set(page.id, page);
    else if (!knows || unknown.length > 0) told.set(page.id, page);
  }
  if (toRead.size > 0) {
    const which = toRead.size === 1 ? "this Page" : "these Pages";
    const lines = [...toRead.values()].map((page) => `- ${linkToPage(page)}`);
    throw new ToolRefusal(
      `Nothing was changed, in no Page. Read ${which} first:\n${asContent(lines.join("\n"))}`,
    );
  }
  if (told.size === 0) return;
  const linkOf = linksSeen(sight);
  const lines = [...told.values()].map((page) => {
    const setup = setupAround(databases, page);
    if (!setup || page.parentId === null) {
      known.saw(page);
      // Its title is all that this call may write over.
      const looks = [
        page.style?.cover ? coverForAgent(page.style.cover) : "",
        styleForAgent(page.style),
      ];
      const said = looks.flatMap((look) => (look ? `. ${look.slice(0, -1)}` : "")).join("");
      return `- ${linkToPage(page)}${page.icon === null ? "" : `, with the icon ${page.icon}`}${said}`;
    }
    const worked = databases.workedOut(page.parentId, { sees: sight.seeing() })!;
    const values = knownValues(setup, databases.values(page.id), { cut: true });
    known.saw(page, new Map([...(known.get(page.id)?.values ?? []), ...values]));
    return `- ${linkToPage(page)}${asTemplate(page)}: ${valuesInLine(worked, page.id, linkOf) || "all empty"}`;
  });
  const [which, are] =
    told.size === 1 ? ["one of these Pages", "it is"] : [`${told.size} of these Pages`, "they are"];
  throw new ToolRefusal(
    `Nothing was changed, in no Page. You hadn't read ${which}. This is how ${are} now, and what isn't named is empty; make the same call again if it is still right:\n${asContent(lines.join("\n"))}`,
  );
}

function edit(
  tools: SessionTools,
  pages: TogetherPages,
  page: Page,
  { title: given, icon: givenIcon, cover: givenCover, style, values = {}, passages = [] }: Asked,
  knows: KnownPage,
): { change: Edited; knows: KnownPage; days: string } {
  const { sight, pages: kept, databases, today } = tools;
  const names = Object.keys(values);
  const isBeside = [given, givenIcon, givenCover, style].some((each) => each !== undefined);
  if (!isBeside && !passages.length && !names.length) {
    throw new ToolRefusal(
      "Say what to change: `passages`, `title`, `icon`, `cover`, `style` or `values`.",
    );
  }
  if (page.database && passages.length > 0) {
    throw new ToolRefusal(
      "A Database has no text of its own. Its title, icon, cover and style can be changed here, and each of its rows.",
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
  if (givenCover !== undefined) {
    const was = page.style?.cover ?? null;
    const cover = givenCover && coverFrom(givenCover, was);
    if (!isDeepStrictEqual(cover, was)) {
      pages.setStyle(page.id, { part: "cover", to: cover });
      change.cover = { from: was, to: cover };
    }
  }
  let looks = page.style;
  if (style !== undefined) {
    const changed = partsFrom(style, page.style).flatMap((to) => {
      const before = partOf(page.style, to.part);
      if (isDeepStrictEqual(to, before)) return [];
      pages.setStyle(page.id, to);
      looks = withStylePart(looks, to);
      return { type: "style", ...to, before: before.to } as StyleEdit;
    });
    if (changed.length > 0) change.style = changed;
  }
  const valuesKnown = new Map(knows.values);
  let days = "";
  if (names.length > 0) {
    const setup = setupAround(databases, page);
    if (!setup) throw new ToolRefusal("Only a row, a Page directly in a Database, has values.");
    const held = databases.values(page.id);
    const changed: Edited["values"] = [];
    const reading = { today: today(), sight, held, ofTemplate: isTemplate(page) };
    const next: Record<string, StoredValue | null> = {};
    for (const { property, value } of valuesGiven(setup, values, reading)) {
      const { id } = property;
      const was = held[id] ?? null;
      if (!sameValue(valuesKnown.get(id) ?? null, was)) {
        throw new ToolRefusal(
          "One of these values was changed since you read it. Read the Page again.",
        );
      }
      valuesKnown.set(id, value);
      next[id] = value;
      if (sameValue(value, was)) continue;
      changed.push(
        databases.forThePerson(() => changeForChat(property, was, value, titlesFor(tools))),
      );
    }
    // Those it gives as they are already count as given too, so none of them follows.
    const follows = pages.giveValues(page.id, next);
    days = followsTold(setup, follows, today());
    for (const [id, day] of Object.entries(follows)) {
      const property = propertiesOf(setup).find((each) => each.id === id)!;
      valuesKnown.set(id, day);
      changed.push(
        databases.forThePerson(() =>
          changeForChat(property, held[id] ?? null, day, titlesFor(tools)),
        ),
      );
    }
    if (changed.length > 0) change.values = changed;
  }
  if (passages.length === 0)
    return { change, knows: { ...knows, title, text, values: valuesKnown }, days };
  const before = kept.read(page.id);
  let now = before;
  const views = viewWords(tools, () => [now, text]);
  for (const [index, passage] of passages.entries()) {
    const which = passages.length > 1 ? `Passage ${index + 1}: ` : "";
    const did = passageOf({ now, known: text, views }, passage, which);
    refuseUnseenLinks(sight, did.after, before);
    refuseUnseenViews(tools, did.after, before);
    pages.write(page.id, did.steps);
    // A synced block that it put in says by now what it says elsewhere.
    now = did.steps.length > 0 ? kept.read(page.id) : did.after;
    text = did.text;
    if (did.steps.length > 0) change.passages.push({ before: did.before, after: did.came });
  }
  days = [days, looksMissing(now, looks)].filter(Boolean).join(". ");
  return { change, knows: { ...knows, title, text, values: valuesKnown }, days };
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
    if (error instanceof PassageError) {
      const isView = error.why === "missing" && areOfView(old);
      throw new ToolRefusal(which + why[error.why] + (isView ? aboutViewsGone : ""));
    }
    throw error;
  }
}

const aboutViewsGone =
  " What a View says goes by its Database, so it reads otherwise once a Property or a value there is renamed or deleted: read the Page again after that.";

const why: Record<NotReplaced, string> = {
  missing:
    "The Page didn't have these words when you read it. Give them as read does, or read it again. What a link to a Page says is that Page's title, and changes only with it.",
  several: "These words stand there more than once. Take in more of what is around them.",
  changed: "This passage was changed since you read it. Read the Page again, then change it.",
  unsayable:
    "This passage can't be changed as Markdown: it is in a table with merged cells, say. Take less of the Page into it, or leave it to the person.",
};
