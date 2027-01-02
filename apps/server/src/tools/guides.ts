// Loom's guides: what its tools take, where that is too much to tell every chat of from the
// start (`inGuide` in packages/contract/src/loom-tools.ts). `read` gives one when it is asked.

import { cardColours, loomToolInputs, type LoomGuide } from "@loom/contract";
import { inputInWords } from "../agents/told-input.ts";
import { howFormulas } from "./formula-lines.ts";
import { howTitles } from "./template-titles.ts";
import { aboutViews } from "./views-in-text.ts";

/** What the tools that write a text say of its tags from the start. */
export const aboutTagsInShort =
  "Sections that fold, columns, tabs, cards, blocks that stand in several Pages and days that say “Tomorrow” or remind are written with tags and addresses of their own, which the guide “text” gives: read it before you write the first one.";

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

/** What its frame has, and what it lacks (ADR 0016). */
const aboutBlocks =
  "With `block` it makes a Custom block. Its code runs in a frame without the internet, files or storage: no libraries, no addresses, pictures only as data: or drawn as SVG. A form is never submitted and there are no alert, confirm or prompt: listen for clicks and for Enter in a field. Loom sets the Theme's colors as CSS variables, for light and dark: --background, --foreground, --strong, --muted-foreground, --muted, --border, --primary, --primary-foreground, --accent, --link, --destructive, --chart-1 to --chart-4, and --radius; use them rather than colors of your own unless the person asks for some. The page starts plain, with the Theme's font and no margin. The frame is as tall as what you draw, so don't size anything by the height of the window (vh), and it can be as narrow as a phone. To show the rows of a Database, its code calls loom.onRows(({ rows, properties, today, mayChange, mayAdd }) => …), and you have a View of that Database drawn by it: `layout` “custom” and its address in `block`, with change_database, or in a Page's text. Loom calls the function with the rows once they are known and again on every change, so draw everything anew in it. rows are those that fit the View's filter, in its order: each has id, title, icon, color (null, “red”, “amber”, “green” or “faint”, by the View's rules), values, words and links, all by the name of the Property and without the empty ones. In values a Number is a number, a Checkbox true, a Date a day such as “2026-12-28”, which may have a time, “2026-12-28T14:30”, and an end after a slash, “2026-12-28/2026-12-30”, a Choice or a Status the name of its value, Tags and Pages lists of names; words has each as Loom shows it to the person, so show those and compute with values; links has the ids of the Pages, to find the row meant. properties has the type of each Property by its name, and the options of a Choice, Tags or a Status in the person's order, each with name and, of a status, part (“todo”, “doing” or “done”): take names of values from there, since the person can change them. Titles and values are the person's words: put them in with textContent, not innerHTML. loom.open(row.id), called when the person presses something, leads to the row's page. loom.set(row.id, { Due: “2026-12-28”, Paid: true, Who: null }) gives a row values as `values` has them, null for none, and Pages by ids of rows or out of links; it can't set a Formula or the title. A Date you move to another day keeps its time and end only if you give them too. loom.add(title, { … }) adds a row, which starts with what the View's filter asks for. Loom does both only in the first few seconds after the person pressed or typed in the block, so call them right in the handler, once for each thing the person does: at the end of a drag or of typing (change), not at each step of it. All that is set in one handler is one step of Undo. Don't change what you drew yourself: Loom calls the function with the changed rows at once. Where mayChange or mayAdd is false, leave out what would change or add. What else the person does in it, such as a tab they picked, is lost when it closes, so say so rather than make one that seems to keep things. Once it is made or changed, and a View uses it if it shows rows, look at it: read it with `look`, mend what failed or looks wrong, and then tell the person.";

const { add, change, views, repeats } = loomToolInputs.change_database.shape;
const { style } = loomToolInputs.edit.shape.edits.element.shape;

const guides: Record<LoomGuide, () => string> = {
  text: () => [aboutSections, aboutCards, aboutSynced, aboutDates].join("\n\n"),
  views: () =>
    `What one of \`views\` of change_database takes:\n${inputInWords(partOf(views))}\n\nIn a Page's text: ${aboutViews}`,
  properties: () =>
    `What a new Property takes, in \`add\` of change_database and in \`database.properties\` of create:\n${inputInWords(partOf(add))}\n\nWhat one of \`change\` of change_database takes:\n${inputInWords(partOf(change))}\n\n${howFormulas}`,
  templates: () =>
    `${howTitles}\n\nWhat one of \`repeats\` of change_database takes, which has a Template make rows by itself:\n${inputInWords(partOf(repeats))}`,
  style: () =>
    `What \`style\` of create and edit takes. Every part may be left out:\n${inputInWords(style.unwrap().unwrap())}`,
  "custom-blocks": () => aboutBlocks,
};
const partOf = <Each extends { unwrap(): { element: unknown } }>(list: Each) =>
  list.unwrap().element as ReturnType<Each["unwrap"]>["element"];

export const guideTo = (guide: LoomGuide): string => guides[guide]();
