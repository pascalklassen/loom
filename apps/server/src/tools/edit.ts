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
import { pageMarkdown } from "@loom/pages/markdown";
import { withLinkNames } from "@loom/pages/passages";
import type { Node } from "@tiptap/pm/model";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { GivingPages } from "../pages/pages.ts";
import { changedLines } from "./changed-lines.ts";
import { asContent, linkToPage, neverToTest } from "./content.ts";
import { coverForAgent, coverFrom, coversBrought, type ReadyCover } from "./cover.ts";
import { aboutTagsInShort } from "./guides.ts";
import { iconIn } from "./icon.ts";
import { aboutEmbeds, aboutFiles, filesPlaced, placed } from "./placed.ts";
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
  alongTold,
  answered,
  asTitle,
  givenInOneGo,
  named,
  part,
  refuseUnseenLinks,
  titlesFor,
  type Done,
  type SessionTools,
} from "./session-tools.ts";
import { lookFirst } from "./look-at-page.ts";
import { looksMissing, partsFrom, styleForAgent } from "./page-look.ts";
import { namesSince } from "./source-news.ts";
import { titleTold } from "./template-titles.ts";
import { aboutViewsInShort, refuseUnseenViews, viewWords } from "./views-in-text.ts";

type Asked = Omit<LoomToolInput<"edit">["edits"][number], "cover"> & {
  cover?: ReadyCover | null | undefined;
};
type Edited = Extract<ToolPageChange, { type: "edited" }>;

export function editTool(tools: SessionTools): AgentTool {
  const { sight, wroteOn } = tools;
  return loomTool("edit", {
    description: `Changes Pages: passages of their text, their title, their icon, their cover, style and width, and the values of rows; up to ${pagesAtOnce} in one call, all of them or none. Read a Page before you change it. Replace only the words that change, not the Page: the person may be writing in it, and it is refused where they have changed the passage since you read it; it then says what is different. To put other blocks around a part of the Page, or take them away, such as tabs in place of folding sections, replace the tags alone, each in a passage of its own, all in one call: what is between them stays and needn't be sent. ${aboutTagsInShort} ${aboutFiles} ${aboutEmbeds} ${aboutViewsInShort} ${neverToTest} It doesn't ask the person first; they see the change at once and find it in the Page's history.`,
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
      const { did: done, along } = givenInOneGo(tools, (pages) => {
        return edits.map((asked, index): Done => {
          const page = part(`Page ${index + 1} of these`, () => sight.pageToChange(asked.page));
          return part(named(page), () => {
            if (!before.has(page.id)) before.set(page.id, tools.pages.read(page.id));
            const { change, title, days } = edit(tools, pages, page, asked, before.get(page.id)!);
            const now = { ...page, title };
            const titled = asked.title === undefined ? undefined : titleTold(tools, now);
            const about = [titled, days].filter(Boolean).map((each) => `. ${each}`);
            return { page: now, change, ...(about.length > 0 ? { about: about.join("") } : {}) };
          });
        });
      });
      wroteOn([...before.keys()]);
      await rememberLines(tools, before);
      const restyled = edits.some(({ cover, style }) => cover || style);
      const did = `Changed.${restyled ? lookFirst(tools) : ""}${alongTold(tools, along)}`;
      return answered(did, done, sight.pages());
    },
  });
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
    // How wide it is shown is nothing it could write over.
    const { page: _page, wide: _wide, ...others } = edits[index]!;
    if (Object.values(others).every((each) => each === undefined)) continue;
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
  pages: GivingPages,
  page: Page,
  {
    title: given,
    icon: givenIcon,
    cover: givenCover,
    style,
    wide,
    values = {},
    passages = [],
  }: Asked,
  /** Its text as the call began. */
  textBefore: Node,
): { change: Edited; title: string; days: string } {
  const { sight, known, pages: kept, databases, today } = tools;
  const names = Object.keys(values);
  const isBeside = [given, givenIcon, givenCover, style, wide].some((each) => each !== undefined);
  if (!isBeside && !passages.length && !names.length) {
    throw new ToolRefusal(
      "Say what to change: `passages`, `title`, `icon`, `cover`, `style`, `wide` or `values`.",
    );
  }
  if (page.database && passages.length > 0) {
    throw new ToolRefusal(
      "A Database has no text of its own. Its title, icon, cover and style can be changed here, and each of its rows.",
    );
  }
  const change: Edited = { type: "edited", passages: [], format: pageFormat };
  let { title } = page;
  if (given !== undefined) {
    known.mayRetitle(page);
    title = asTitle(given);
    known.saw({ id: page.id, title });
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
  if (wide !== undefined && wide !== page.wide) {
    if (page.locked) throw new ToolRefusal("The person locked it, so its width stays too.");
    tools.widened(page);
    kept.setWide(page.id, wide);
    change.wide = wide;
  }
  let days = "";
  if (names.length > 0) {
    const setup = setupAround(databases, page);
    if (!setup) throw new ToolRefusal("Only a row, a Page directly in a Database, has values.");
    const held = databases.values(page.id);
    const changed: Edited["values"] = [];
    const reading = { today: today(), sight, held, ofTemplate: isTemplate(page) };
    const next: Record<string, StoredValue | null> = {};
    const all = valuesGiven(setup, values, reading);
    known.mayGive(
      page.id,
      all.map(({ property }) => property.id),
      held,
    );
    for (const { property, value } of all) {
      const { id } = property;
      const was = held[id] ?? null;
      next[id] = value;
      if (sameValue(value, was)) continue;
      changed.push(
        databases.forThePerson(() => changeForChat(property, was, value, titlesFor(tools))),
      );
    }
    // Those it gives as they are already count as given too, so none of them follows.
    const follows = pages.giveValues(page.id, next);
    known.gave(page.id, { ...next, ...follows });
    days = followsTold(setup, follows, today());
    for (const [id, day] of Object.entries(follows)) {
      const property = propertiesOf(setup).find((each) => each.id === id)!;
      changed.push(
        databases.forThePerson(() =>
          changeForChat(property, held[id] ?? null, day, titlesFor(tools)),
        ),
      );
    }
    if (changed.length > 0) change.values = changed;
  }
  if (passages.length === 0) return { change, title, days };
  const before = kept.read(page.id);
  let now = before;
  const views = viewWords(tools, () => [now, known.get(page.id)?.text ?? null]);
  for (let done = 0; done < passages.length;) {
    const { took, did } = known.write(page.id, passages.slice(done), {
      now,
      views,
      about: (nth) => (passages.length > 1 ? `Passage ${done + nth + 1}: ` : ""),
      changes: () => changesTold(tools, page, textBefore),
      excerpt: (text) => asContent(withLinkNames(text, namesSince(sight, page, now))),
    });
    done += took;
    refuseUnseenLinks(sight, did.after, before);
    refuseUnseenViews(tools, did.after, before);
    pages.write(page.id, did.steps);
    // A synced block that it put in says by now what it says elsewhere.
    now = did.steps.length > 0 ? kept.read(page.id) : did.after;
    if (did.steps.length === 0) continue;
    change.passages.push(
      ...did.shown.map(({ before: stood, came }) => ({ before: stood, after: came })),
    );
  }
  days = [days, looksMissing(now, looks)].filter(Boolean).join(". ");
  return { change, title, days };
}

/**
 * What others changed in a Page's text since the agent read it. Once it was told all of that
 * it knows the text, and can make its call again without another read.
 */
function changesTold({ sight, known, databases }: SessionTools, page: Page, now: Node): string {
  const readAgain = "Read the Page again, then change it.";
  const was = known.beforeCall(page.id)?.text;
  if (!was) return readAgain;
  const nameOf = namesSince(sight, page, now);
  const views = viewWords({ sight, databases }, () => []);
  const [old, text] = [was, now].map((doc) => pageMarkdown(doc, nameOf, views)) as [string, string];
  const { lines, isAll } = changedLines(old, text);
  if (lines.length === 0) return readAgain;
  if (isAll) known.wasTold(page.id, now);
  const next = isAll
    ? "This is all that is different by now, so make your change to that, without reading the Page again."
    : "This is some of what is different by now. Read the Page again, then change it.";
  return `${next} A line with - was there before, a line with + is there now, and … stands for what is still the same:\n${asContent(lines.join("\n"))}`;
}
