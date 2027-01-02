// Claude's Create: new Pages, with their text.

import {
  counted,
  isTemplate,
  pagesAtOnce,
  pagesIn,
  pagesUnder,
  pageIdFrom,
  pageTitle,
  type DatabaseSetup,
  type Page,
  type PagePlace,
  type PageStyle,
  type ToolPageChange,
} from "@loom/contract";
import { blockCode, pageFormat, saysBreak, withTabNames, type PageDoc } from "@loom/pages";
import { addressIn, docOf, readMarkdown } from "@loom/pages/markdown";
import {
  fromLooms,
  loomTemplateNamed,
  loomTemplates,
  propertiesOf,
  setByRules,
} from "@loom/databases";
import type { Node } from "@tiptap/pm/model";
import { randomUUID } from "node:crypto";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { titleOfCopy } from "../pages/copy-page.ts";
import type { TogetherPages } from "../pages/pages.ts";
import { linkToPage, neverToTest } from "./content.ts";
import { coverFrom, coversBrought } from "./cover.ts";
import { aboutTagsInShort } from "./guides.ts";
import { iconIn } from "./icon.ts";
import { aboutEmbeds, aboutFiles, filesPlaced, placed } from "./placed.ts";
import type { KnownPage } from "./known-pages.ts";
import { lookFirst } from "./look-at-page.ts";
import { looksMissing, newStyle } from "./page-look.ts";
import { rememberLines } from "./lines-said.ts";
import {
  knownValues,
  propertiesForAgent,
  setupAround,
  setupGiven,
  followsTold,
  valuesForChat,
  valuesGiven,
} from "./row-values.ts";
import {
  alongTold,
  answered,
  asTitle,
  givenInOneGo,
  part,
  refuseUnseenLinks,
  titlesFor,
  type Done,
  type SessionTools,
} from "./session-tools.ts";
import type { Sight } from "./sight.ts";
import { titleTold } from "./template-titles.ts";
import { aboutViewsInShort, refuseUnseenViews, viewWords } from "./views-in-text.ts";

export function createTool(tools: SessionTools): AgentTool {
  const { sight, known, places, databases, today, wroteOn } = tools;
  return loomTool("create", {
    description: `Makes new Pages, up to ${pagesAtOnce} in one call: all of them or none. They stand on top of what is in their place, in the order you give. The text is Markdown: headings, lists, checklists (“- [ ]”), quotes, code, tables, dividers (“---”), and links, to a website as [words](https://…) and to a Page as [its title](/pages/<id>). A Workspace, a chat and a file have such an address too. “<br>” starts a new line in the same block, and ==words== are highlighted. An equation is TeX, $x^2$ in a line, or with $$ on the lines around it. Code in “mermaid” shows as the diagram it draws. A quote whose first line starts with an emoji, or with one of the icons a Page can have, is a callout: “> 💡 …”, “> :info/blue: …”. Both hold lines and lists alone. ${aboutTagsInShort} ${aboutFiles} ${aboutEmbeds} ${aboutViewsInShort} With \`database\` it makes a Database; a Page \`in\` a Database is a new row of it, and may have \`values\`. In the title of a Database's Template braces stand for what each new row fills in; the guide “templates” says how. With \`from\` it starts as a copy of a Template or of any Page, with all that is in it: so you duplicate a Page or a Database without writing it again. Or it starts as a Database from one of Loom's own, by its name: ${loomsInWords}. With \`block\` it makes a Custom block, in a frame with rules of its own: read the guide “custom-blocks” before you write one. ${neverToTest} It doesn't ask the person first; they see the Pages at once.`,
    readOnly: false,
    run: async ({ pages: wanted }) => {
      const texts = await placed(
        tools,
        wanted.map(({ text = "" }, index) => ({ about: `Page ${index + 1} of these`, text })),
      );
      const covers = await coversBrought(
        tools,
        wanted.map(({ cover }, index) => ({ about: `Page ${index + 1} of these`, cover })),
      );
      const valuesPlaced = await filesPlaced(
        tools,
        wanted.map((each, index) => ({
          about: `Page ${index + 1} of these`,
          values: each.values,
          row: () => ({ setup: setupAround(databases, sight.place(each.in)) }),
        })),
      );
      const asked = wanted.map((each, index) => ({
        ...each,
        values: valuesPlaced[index],
        text: texts[index]!,
        cover: covers[index],
      }));
      const {
        did: { all, done },
        along,
      } = givenInOneGo(tools, (pages) => {
        const views = viewWords(tools, () => []);
        const positionOf = inTheirOrder(pages, asked.length);
        const made = asked
          .map((each, index) => ({ ...each, about: `Page ${index + 1} of these` }))
          .map((each) =>
            part(each.about, () => {
              const {
                title,
                text,
                icon,
                cover,
                wide,
                in: where,
                database,
                block,
                from,
                template,
              } = each;
              const looks = newStyle(cover ? coverFrom(cover, null) : null, each.style);
              const { values = {} } = each;
              const own = typeof from === "string" ? loomTemplateNamed(from) : undefined;
              if ((database || own) && text.trim() !== "") {
                throw new ToolRefusal("A Database has no text of its own. Leave `text` out.");
              }
              const doc = docOf(readMarkdown(text.replaceAll(/^\s*\n|\s+$/g, ""), views));
              refuseUnseenLinks(sight, doc);
              refuseUnseenViews(tools, doc);
              if (block) refuseNoBlock(doc, { isMore: Boolean(database || from) });
              const place = {
                ...sight.place(where),
                // A Workspace has no Templates: without a place that is the Project's.
                ...(template && where === undefined ? { workspaceId: null } : {}),
              };
              if (database && from) {
                throw new ToolRefusal(
                  "What a Template is, is its own to say: leave `database` out.",
                );
              }
              const around = setupAround(databases, place);
              if (!around && Object.keys(values).length > 0) {
                throw new ToolRefusal(
                  "Only a row has values: put it `in` a Database, or leave `values` out.",
                );
              }
              const reading = { today: today(), sight, ofTemplate: template };
              const given = around ? valuesGiven(around, values, reading) : [];
              const ready = own && fromLooms(own, randomUUID);
              const setup = ready?.setup ?? (database && setupGiven(database, tools));
              const held = Object.fromEntries(
                given.map(({ property, value }) => [property.id, value]),
              );
              const source = own || !from ? null : pageToCopy(sight, from);
              const copyOf = source && !isTemplate(source) ? source : null;
              if (copyOf) refuseOddCopy(copyOf, { text, isTemplate: template === true });
              const { from: madeFrom, ...page } = pages.create({
                ...place,
                position: positionOf(place),
                title: asTitle(title) || (copyOf ? calledAsCopy(sight, copyOf, place) : ""),
                icon: iconIn(icon ?? null) ?? ready?.icon,
                style: looks,
                wide,
                doc,
                setup,
                block,
                dayProperty: ready?.dayProperty,
                values: held,
                template,
                // Loom's own are no Pages.
                from: own || from === null ? null : source?.id,
                copiesAny: copyOf !== null,
              });
              const knows: KnownPage = madeFrom
                ? // What came from the Template, the agent may not have read.
                  {
                    title: page.title,
                    text: null,
                    values: new Map(given.map(({ property, value }) => [property.id, value])),
                  }
                : {
                    title: page.title,
                    text: doc,
                    values:
                      around && knownValues(around, databases.values(page.id), { cut: false }),
                    setup: databases.setup(page.id) ?? undefined,
                  };
              const says = madeFrom ? tools.pages.read(page.id) : doc;
              // What a Template said of a Date is no news of Loom's.
              const days =
                around && !madeFrom ? setBesides(around, page.id, Object.keys(held), tools) : "";
              return { page, doc: says, setup, given, knows, from: madeFrom, copyOf, own, days };
            }),
          );
        const seen = sight.pages();
        const now = places();
        return {
          all: seen,
          done: made.map(({ page, doc, setup, given, knows, from, copyOf, own, days }): Created => {
            const values = databases.forThePerson(() => valuesForChat(given, titlesFor(tools)));
            const change: ToolPageChange = {
              type: "created",
              in: now.of(page, seen),
              ...startOf(doc),
              ...withLooks(page.style),
              ...(setup
                ? { properties: setup.properties.map(({ name, type }) => ({ name, type })) }
                : {}),
              ...(values.length > 0 ? { values } : {}),
              ...(page.block ? { block: true } : {}),
              ...(isTemplate(page) ? { template: true } : {}),
              ...(copyOf ? { copyOf: pageTitle(copyOf) } : from ? { from: pageTitle(from) } : {}),
              ...(own ? { from: loomTemplates[own].name() } : {}),
            };
            const worked = own && databases.workedOut(page.id, { sees: sight.seeing() });
            const isUnused = own === "daily-notes" && !tools.pages.keepsDailyNotes(page.id);
            const about = worked
              ? `, from Loom's own Template “${loomTemplates[own].name()}”. ${isUnused ? "“Today” doesn't put its notes in this one. " : ""}${propertiesForAgent(worked, seen)}`
              : copyOf
                ? `, a copy of ${linkToPage(copyOf)}${withInside(seen, page)}`
                : from
                  ? `, from the Template ${linkToPage(from)}`
                  : "";
            const titled = titleTold(tools, page);
            const more = [titled, days, looksMissing(doc, page.style)]
              .filter(Boolean)
              .map((each) => `. ${each}`);
            return { page, change, knows, about: `${about}${more.join("")}` };
          }),
        };
      });
      for (const { page, knows } of done) known.set(page.id, knows);
      wroteOn(done.map(({ page }) => page.id));
      const isAnyUnread = done.some(({ knows }) => knows.text === null);
      await rememberLines(tools, new Map(done.map(({ page }) => [page.id, null])));
      const isStyled = done.some(({ page }) => page.style && !page.block);
      const next = isAnyUnread
        ? "Made. Read one that came from a Template or is a copy before you change it."
        : "Made. You know what they say, so you can change them right away.";
      return answered(
        `${next}${isStyled ? lookFirst(tools) : ""}${alongTold(tools, along)}`,
        done,
        all,
      );
    },
  });
}

/** Its cover, and the rest of its look, for the chat. */
function withLooks({ cover, ...style }: PageStyle = {}): Pick<
  Extract<ToolPageChange, { type: "created" }>,
  "cover" | "style"
> {
  return { ...(cover ? { cover } : {}), ...(Object.keys(style).length > 0 ? { style } : {}) };
}

/** Refuses a Custom block without code, or one that is to be something else besides. */
function refuseNoBlock(doc: Node, { isMore }: { isMore: boolean }): void {
  if (isMore) throw new ToolRefusal("A Custom block takes no `database` and no `from`.");
  if (blockCode(doc) !== null) return;
  throw new ToolRefusal(
    "A Custom block needs its code in `text`: a block of code that starts with ```html.",
  );
}

/** What Loom set in a new row that the agent didn't give it. */
function setBesides(
  around: DatabaseSetup,
  rowId: string,
  given: readonly string[],
  {
    databases,
    today,
  }: Pick<SessionTools, "today"> & {
    databases: Pick<SessionTools["databases"], "values">;
  },
): string {
  const held = databases.values(rowId);
  const byRules = setByRules(around, held);
  const own = propertiesOf(around).filter(
    ({ id, type, todayWhen }) =>
      (todayWhen || type === "id" || byRules.has(id)) &&
      !given.includes(id) &&
      held[id] !== undefined,
  );
  return followsTold(around, Object.fromEntries(own.map(({ id }) => [id, held[id]!])), today());
}

/**
 * Has the Pages of one call stand on top of their places, each place's in the order they are
 * given in. That is also the order they are made in, by which an ID counts them.
 */
function inTheirOrder(pages: Pick<TogetherPages, "onTop">, many: number) {
  const left = new Map<string, number[]>();
  return (place: PagePlace): number => {
    const key = JSON.stringify([place.projectId, place.workspaceId, place.parentId]);
    // Room for all of them: whoever gives a place doesn't know how many follow there.
    if (!left.has(key)) left.set(key, pages.onTop(place, many));
    return left.get(key)!.shift()!;
  };
}

type Created = Done & { knows: KnownPage };

const looms = Object.values(loomTemplates);
const either = new Intl.ListFormat("en-GB", { type: "disjunction" });
const namesOfLooms = either.format(looms.map(({ name }) => `“${name()}”`));
const loomsInWords = looms
  .map(({ name, about }) => `“${name()}” (${about().charAt(0).toLowerCase()}${about().slice(1)})`)
  .join(", ");

/** The Page at an address to start from: one with all that is in it, since that is copied along. */
function pageToCopy(sight: Sight, address: string): Page {
  if (pageIdFrom(address) === null) {
    throw new ToolRefusal(
      `\`from\` is the address of a Template or a Page, or the name of one of Loom's own: ${namesOfLooms}.`,
    );
  }
  return sight.pageToChange(address);
}

/** Refuses what would be no copy of a Page that is no Template. */
function refuseOddCopy(
  page: Page,
  { text, isTemplate: asTemplate }: { text: string; isTemplate: boolean },
): void {
  if (asTemplate) {
    throw new ToolRefusal(
      "A copy of a Page is no Template. Make the Template with its own `text`, or copy one that is a Template.",
    );
  }
  if ((page.database || page.block) && text.trim() !== "") {
    throw new ToolRefusal(
      `A copy of a ${page.database ? "Database" : "Custom block"} takes no \`text\`: leave it out.`,
    );
  }
}

/** "Plan (2)", as the person's own duplicate is called. */
function calledAsCopy(sight: Sight, { title }: Page, place: PagePlace): string {
  const beside = pagesIn(sight.pages(), place).map((page) => page.title);
  return beside.includes(title) ? titleOfCopy(title, beside) : title;
}

/** ", with 4 Pages in it" */
function withInside(seen: readonly Page[], page: Page): string {
  const inside = pagesUnder(seen, page.id).length;
  return inside === 0 ? "" : `, with ${counted(inside, "Page")} in it`;
}

/** How much of a new Page the chat keeps to show, in letters; the Page has all of it. */
const shownAtMost = 4000;

/** What a Page says, as far as the chat shows it. */
function startOf(
  doc: Node,
): Pick<Extract<ToolPageChange, { type: "created" }>, "text" | "format" | "cut"> {
  let size = 0;
  const shown = doc.children.filter((block) => (size += block.nodeSize) <= shownAtMost);
  // Of a first block that is too long by itself, the start of its words.
  const named = withTabNames(doc);
  const start = named.textBetween(0, Math.min(shownAtMost, named.content.size), "\n", (node) => {
    const address = addressIn(node);
    return address === null ? saysBreak(node) : `[Link](${address})`;
  });
  const text = shown.length > 0 ? shown : readMarkdown(start);
  return {
    text: text.map((block) => block.toJSON() as PageDoc),
    format: pageFormat,
    cut: shown.length < doc.childCount,
  };
}
