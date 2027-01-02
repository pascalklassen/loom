// Claude's Create: new Pages, with their text.

import {
  isTemplate,
  pagesAtOnce,
  pageIdFrom,
  pageTitle,
  type DatabaseSetup,
  type Page,
  type PagePlace,
  type PageStyle,
  type ToolPageChange,
  cardColours,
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
import type { TogetherPages } from "../pages/pages.ts";
import { linkToPage, neverToTest } from "./content.ts";
import { coverFrom, coversBrought } from "./cover.ts";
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
import { howTitles, titleTold } from "./template-titles.ts";
import { aboutViews, refuseUnseenViews, viewWords } from "./views-in-text.ts";

const aboutSections =
  'A section that folds shut is <details>, <summary>its title</summary> on the next line, the text in it between empty lines, and </details>; with <summary><h2>its title</h2></summary> the title is a heading, as large as one of “##”. What stands side by side is in <columns>: two to four times <column>, its text between empty lines, </column>, and then </columns>. They are equally wide; <columns widths="8 4"> says otherwise, in twelfths, two at least for each. Several <columns> under each other, each with widths of its own, make a grid of large and small parts, and Loom keeps their gaps even. Where there is less room, four stand two and two, and on a phone columns stand one under the other. Tabs, of which one shows at a time, are in <tabs>: for each of them <tab title="Its name">, its text between empty lines, </tab>, and then </tabs>. A tab may have an icon, <tab title="Budget" icon="💶">. Use them for parts of about the same weight that nobody needs to see at once.';

/** A box around blocks, in a Page of any style. */
const aboutCards = `What belongs together can stand in a card, a box around it: <card>, the blocks between empty lines, and </card>. It holds blocks of any kind, and needs nothing of the Page's style. <card color="blue"> fills it with a color: ${cardColours.join(", ")}. A card in each of two to four columns puts them side by side.`;

/** Blocks that say the same in several Pages (docs/adr/0022-a-synced-block-stands-in-full-in-every-page.md). */
const aboutSynced =
  '<synced id="…">, the blocks between empty lines, and </synced> are blocks that stand in several Pages: what you change in them changes in all of those. The same tag with the same id in another Page puts them there too, with what they say by then. Keep the tags when you rewrite what is around them.';

/** A Date in a text (docs/adr/0018-a-date-is-one-text-with-its-time-and-its-end.md). */
const aboutDates =
  "A day that somebody has to act on or be there for is written as [5 January](/dates/2027-01-05), with a time as /dates/2027-01-05T14:30, through another as /dates/2027-01-05/2027-01-08: the person sees “Tomorrow” there, by the day it is. With ?remind=30m after it, it reminds them so long before its time, with ?remind=1dT18:00 a day before at 18:00, and 0d is the day itself. The message is the line it stands in, and a to-do that is checked reminds of nothing. Add a reminder only where they want to be reminded.";

/** How a Custom block is written: what its frame has, and what it lacks (ADR 0016). */
const aboutBlocks =
  "With `block` it makes a Custom block. Its code runs in a frame without the internet, files or storage: no libraries, no addresses, pictures only as data: or drawn as SVG. A form is never submitted and there are no alert, confirm or prompt: listen for clicks and for Enter in a field. Loom sets the Theme's colors as CSS variables, for light and dark: --background, --foreground, --strong, --muted-foreground, --muted, --border, --primary, --primary-foreground, --accent, --link, --destructive, --chart-1 to --chart-4, and --radius; use them rather than colors of your own unless the person asks for some. The page starts plain, with the Theme's font and no margin. The frame is as tall as what you draw, so don't size anything by the height of the window (vh), and it can be as narrow as a phone. To show the rows of a Database, its code calls loom.onRows(({ rows, properties, today, mayChange, mayAdd }) => …), and you have a View of that Database drawn by it: `layout` “custom” and its address in `block`, with change_database, or in a Page's text. Loom calls the function with the rows once they are known and again on every change, so draw everything anew in it. rows are those that fit the View's filter, in its order: each has id, title, icon, color (null, “red”, “amber”, “green” or “faint”, by the View's rules), values, words and links, all by the name of the Property and without the empty ones. In values a Number is a number, a Checkbox true, a Date a day such as “2026-12-28”, which may have a time, “2026-12-28T14:30”, and an end after a slash, “2026-12-28/2026-12-30”, a Choice or a Status the name of its value, Tags and Pages lists of names; words has each as Loom shows it to the person, so show those and compute with values; links has the ids of the Pages, to find the row meant. properties has the type of each Property by its name, and the options of a Choice, Tags or a Status in the person's order, each with name and, of a status, part (“todo”, “doing” or “done”): take names of values from there, since the person can change them. Titles and values are the person's words: put them in with textContent, not innerHTML. loom.open(row.id), called when the person presses something, leads to the row's page. loom.set(row.id, { Due: “2026-12-28”, Paid: true, Who: null }) gives a row values as `values` has them, null for none, and Pages by ids of rows or out of links; it can't set a Formula or the title. A Date you move to another day keeps its time and end only if you give them too. loom.add(title, { … }) adds a row, which starts with what the View's filter asks for. Loom does both only in the first few seconds after the person pressed or typed in the block, so call them right in the handler, once for each thing the person does: at the end of a drag or of typing (change), not at each step of it. All that is set in one handler is one step of Undo. Don't change what you drew yourself: Loom calls the function with the changed rows at once. Where mayChange or mayAdd is false, leave out what would change or add. What else the person does in it, such as a tab they picked, is lost when it closes, so say so rather than make one that seems to keep things. Once it is made or changed, and a View uses it if it shows rows, look at it: read it with `look`, mend what failed or looks wrong, and then tell the person.";

export function createTool(tools: SessionTools): AgentTool {
  const { sight, known, places, databases, today, wroteOn } = tools;
  return loomTool("create", {
    description: `Makes new Pages, up to ${pagesAtOnce} in one call: all of them or none. They stand on top of what is in their place, in the order you give. The text is Markdown: headings, lists, checklists (“- [ ]”), quotes, code, tables, dividers (“---”), and links, to a website as [words](https://…) and to a Page as [its title](/pages/<id>). A Workspace, a chat and a file have such an address too. “<br>” starts a new line in the same block, and ==words== are highlighted. An equation is TeX, $x^2$ in a line, or with $$ on the lines around it. Code in “mermaid” shows as the diagram it draws. A quote whose first line starts with an emoji, or with one of the icons a Page can have, is a callout: “> 💡 …”, “> :info/blue: …”. Both hold lines and lists alone. ${aboutSections} ${aboutCards} ${aboutSynced} ${aboutDates} ${aboutFiles} ${aboutEmbeds} ${aboutViews} With \`database\` it makes a Database; a Page \`in\` a Database is a new row of it, and may have \`values\`. ${howTitles} With \`from\` it starts as a copy of a Template, or as a Database from one of Loom's own, by its name: ${loomsInWords}. ${aboutBlocks} ${neverToTest} It doesn't ask the person first; they see the Pages at once.`,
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
              const { title, text, icon, cover, in: where, database, block, from, template } = each;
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
              const { from: madeFrom, ...page } = pages.create({
                ...place,
                position: positionOf(place),
                title: asTitle(title),
                icon: iconIn(icon ?? null) ?? ready?.icon,
                style: looks,
                doc,
                setup,
                block,
                dayProperty: ready?.dayProperty,
                values: held,
                template,
                // Loom's own are no Pages.
                from: own ? null : from && templateSeen(sight, from).id,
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
              return { page, doc: says, setup, given, knows, from: madeFrom, own, days };
            }),
          );
        const seen = sight.pages();
        const now = places();
        return {
          all: seen,
          done: made.map(({ page, doc, setup, given, knows, from, own, days }): Created => {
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
              ...(from ? { from: pageTitle(from) } : {}),
              ...(own ? { from: loomTemplates[own].name() } : {}),
            };
            const worked = own && databases.workedOut(page.id, { sees: sight.seeing() });
            const isUnused = own === "daily-notes" && !tools.pages.keepsDailyNotes(page.id);
            const about = worked
              ? `, from Loom's own Template “${loomTemplates[own].name()}”. ${isUnused ? "“Today” doesn't put its notes in this one. " : ""}${propertiesForAgent(worked, seen)}`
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
        ? "Made. Read one that came from a Template before you change it."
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

/** The Template at an address: one with all that is in it, since that is copied along. */
function templateSeen(sight: Sight, address: string): Page {
  if (pageIdFrom(address) === null) {
    throw new ToolRefusal(
      `\`from\` is the address of a Template, or the name of one of Loom's own: ${namesOfLooms}.`,
    );
  }
  const page = sight.pageToChange(address);
  if (isTemplate(page)) return page;
  throw new ToolRefusal(
    "`from` is the address of a Template, and that Page is none. find marks those that are.",
  );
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
