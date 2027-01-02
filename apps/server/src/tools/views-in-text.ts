// The Views of a Database in a Page's text as an agent reads and writes them: a block of
// the language "view", with the address of the Database and a line for each setting, by the
// names of the Properties and in the words of `views` in Change a Database. A line "tab"
// starts another View of the same block, and has its name.
//
// A Session gets those names only of a Database it sees, and can point no View at
// another (docs/adr/0007-agents-see-one-project.md). One that a text has already stays as it
// is: then its lines say its settings by their ids, and are the same whether its
// Database is in another Project, in the Trash or gone.

import {
  maxViewsInBlock,
  pageAddressOf,
  pageIdFrom,
  viewBlockSettings,
  type DatabaseSetup,
  type Page,
} from "@loom/contract";
import { viewNamed } from "@loom/databases";
import {
  customBlocksIn,
  newRowsIn,
  viewsIn,
  viewsOfBlock,
  type CustomBlockAttrs,
  type NewRowAttrs,
  type ViewAttrs,
  type ViewInBlock,
} from "@loom/pages";
import type { ViewWords } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { aboutBlocksInText, blockSeen, customBlockWords } from "./custom-block-in-text.ts";
import { aboutNewRows, newRowWords } from "./new-row-in-text.ts";
import type { SessionTools } from "./session-tools.ts";
import { seenByView } from "./view-seen.ts";
import {
  isSetting,
  settingNames,
  settingsRead,
  settingsSaid,
  type SettingLines,
} from "./view-settings.ts";

export const aboutViews =
  'A View of a Database stands in the text as a block of code in the language “view”. Its first line is “database: /pages/<id>”, and that is all a new one needs: it is a table then, with every Property but the hidden ones. Each further line is a setting and its value as JSON, in the words that `views` has in change_database: layout, columnsFrom, groups, under, chart, gallery, calendar, timeline, tiles, block, totals, folded, match, filters, colours, sorts, shown, widths, wrapped, opens, on; so “layout: "board"” or “filters: [{"property": "Spec", "test": "this-page"}]”. “this-page” is a test that only a View in a Page can have: a Pages Property links to the Page the View stands in. A line that is left out is as in a new View. One block can have several Views of its Database, as tabs over the rows: “tab: "This month"” starts another one with that name, and the lines after it are its own; “name: "This week"” names the first. “hidesControls: true”, right after the address, shows the rows alone, without the tabs, Filter, Sort and New over them: for a Page that is set up and only to be used. Prefer tabs to several blocks of one Database under each other. The Database\'s name isn\'t shown: where the rows need a title, put a heading before the block. Its rows are never in the text. ' +
  `${aboutNewRows} ${aboutBlocksInText}`;

/** What the tools that write a text say of it from the start; the guide “views” has the rest. */
export const aboutViewsInShort =
  "A View of a Database stands in the text as a block of code in the language “view”, whose first line is “database: /pages/<id>”; that alone shows a table. A button for new rows is one in the language “new-row”, and a Custom block that shows no rows, such as a timer, one in “custom-block” with the line “block: /pages/<id>”. Read the guide “views” before you write one with more than that line.";

/** The line that is the block's own, whichever of its Views shows. */
const hides = "hidesControls";

/** The Database a View looks at, while the Session sees it. */
export interface SeenDatabase {
  page: Page;
  setup: DatabaseSetup;
}
type Tools = Pick<SessionTools, "sight" | "databases">;

/** Looks a Database up once for each call: a text may have many Views of one. */
export function databasesSeen({ sight, databases }: Tools): (id: string) => SeenDatabase | null {
  const found = new Map<string, SeenDatabase | null>();
  let seen: ReadonlyMap<string, Page> | undefined;
  return (id) => {
    const known = found.get(id);
    if (known !== undefined) return known;
    seen ??= new Map(sight.pages().map((page) => [page.id, page]));
    const page = seen.get(id);
    const setup = page && databases.setup(id);
    const database = page && setup ? { page, setup: databases.gives(id, setup) } : null;
    found.set(id, database);
    return database;
  };
}

/** The lines of one View by their names; `name` is there where it has one. */
type Lines = SettingLines;
/** A block as it is written: what it says of its Database and of itself, and the lines of each of its Views. */
interface Written {
  /** "database", and "kept" where the Session doesn't see that; "hidesControls" where it does. */
  block: Lines;
  views: readonly [Lines, ...Lines[]];
}

const asLines = (lines: Lines, called = "name") =>
  [...lines].map(([name, value]) => `${name === "name" ? called : name}: ${value}`);
const asText = ({ block, views: [first, ...others] }: Written) =>
  [...asLines(block), ...asLines(first), ...others.flatMap((each) => asLines(each, "tab"))].join(
    "\n",
  );

/** The settings by their ids. What the Views are called may be the Database's words, so it isn't said. */
function keptOf({ database: _id, name: _name, more, ...first }: ViewAttrs): string {
  const others = more.map(({ name: _its, ...settings }) => settings);
  return JSON.stringify(others.length > 0 ? { ...first, more: others } : first);
}

/** `there` are the texts that have Views already: what stands in one of them may stay. */
export function viewWords(tools: Tools, there: () => readonly (Node | null)[]): ViewWords {
  const databaseOf = databasesSeen(tools);
  const linesOf = (block: ViewAttrs): Written => {
    const seen = databaseOf(block.database);
    const address = ["database", pageAddressOf(block.database)] as const;
    if (!seen) return { block: new Map([address, ["kept", keptOf(block)]]), views: [new Map()] };
    const [first, ...others] = viewsOfBlock(block).map((view) => viewLines(view, seen.setup));
    const itself = block.hidesControls ? [address, [hides, "true"] as const] : [address];
    return { block: new Map(itself), views: [first!, ...others] };
  };
  return {
    ...newRowWords(tools, {
      databaseOf,
      named: (address) => named(tools, address, "a button for its rows"),
      there,
    }),
    ...customBlockWords(tools, there),
    write: (block) => asText(linesOf(block)),
    read: (text) => {
      const lines = /^\s*database\s*:/.test(text) ? linesIn(text) : null;
      const address = lines?.block.get("database");
      if (!lines || address === undefined) {
        throw new ToolRefusal(
          "A block in the language “view” is a View of a Database, and starts with “database: /pages/<id>”. For code, name another language.",
        );
      }
      const id = pageIdFrom(address);
      const standing = there()
        .flatMap((doc) => (doc ? viewsIn(doc) : []))
        .filter((block) => block.database === id)
        .map((block) => ({ block, lines: linesOf(block) }));
      const same = standing.find((each) => asText(each.lines) === asText(lines));
      if (same) return same.block;
      const { database, setup } = named(tools, address);
      if (lines.block.has("kept")) throw noSuchLine();
      if (lines.views.length > maxViewsInBlock) {
        throw new ToolRefusal(`A block has ${maxViewsInBlock} Views at most.`);
      }
      const known = standing.flatMap((each) =>
        viewsOfBlock(each.block).map((view, index) => ({ view, lines: each.lines.views[index]! })),
      );
      const settings = lines.views.map((asked) => {
        const like = known
          .map((each) => ({
            ...each,
            equal: [...asked].filter(([name, value]) => each.lines.get(name) === value).length,
          }))
          .toSorted((a, b) => b.equal - a.equal)[0];
        return settingsRead(asked, { setup, like, seen: seenByView(tools, database) });
      });
      const names = namesIn(lines.views);
      const more = settings.slice(1).map((each, index) => ({ ...each, name: names[index + 1]! }));
      const hidesControls = hidesIn(lines.block);
      return { database, ...settings[0]!, name: names[0] ?? null, more, hidesControls };
    },
  };
}

/** Whether a block says that it hides the line over its rows. */
function hidesIn(block: Lines): boolean {
  const written = block.get(hides) ?? "false";
  if (written === "true" || written === "false") return written === "true";
  throw new ToolRefusal(`\`${hides}\` is true or false.`);
}

/** What the Views of a block are called; only the first can be without a name. */
function namesIn(views: readonly Lines[]): (string | null)[] {
  const names = views.map((lines) => {
    const written = lines.get("name");
    if (written === undefined) return null;
    const read = viewBlockSettings.shape.name.safeParse(wordsOf(written));
    if (read.success && read.data !== null) return read.data;
    throw new ToolRefusal("The name of a View is one line of up to 100 letters.");
  });
  for (const [index, name] of names.entries()) {
    const before = names.slice(0, index).flatMap((each) => (each === null ? [] : { name: each }));
    if (name !== null && viewNamed(name, { views: before })) {
      throw new ToolRefusal(`Two Views of one block can't both be called “${name}”.`);
    }
  }
  return names;
}

/** A name as JSON has it, or as it stands there. */
function wordsOf(written: string): string {
  try {
    const value = JSON.parse(written) as unknown;
    if (typeof value === "string") return value.replaceAll(/\s+/g, " ");
  } catch {
    // `tab: This month`, say.
  }
  return written;
}

/** Refused as Read refuses it, when the Session doesn't see it. */
function named({ sight, databases }: Tools, address: string, what = "a View of it") {
  const page = sight.page(address);
  const setup = databases.setup(page.id);
  if (!setup) throw new ToolRefusal(`This Page is no Database, so there can't be ${what}.`);
  return { database: page.id, setup: databases.gives(page.id, setup) };
}

const asKept = (view: ViewAttrs | NewRowAttrs | CustomBlockAttrs) =>
  JSON.stringify(Object.entries(view).toSorted(([a], [b]) => (a < b ? -1 : 1)));

/** Each View, each button for new rows and each Custom block in a text. */
const setUpIn = (text: Node) => [...viewsIn(text), ...newRowsIn(text), ...customBlocksIn(text)];

/**
 * Refuses a text with a View of a Database the Session doesn't see, or Read would give
 * its rows once it does, and one with a button for its rows, or a Custom block it doesn't see. One the Page had before the change stays, set up as it was, and
 * there is no second one of it.
 */
export function refuseUnseenViews(tools: Tools, text: Node, before?: Node): void {
  const had = before ? setUpIn(before).map(asKept) : [];
  for (const view of setUpIn(text)) {
    const at = had.indexOf(asKept(view));
    if (at !== -1) had.splice(at, 1);
    else if ("block" in view && !("database" in view))
      blockSeen(tools.sight, pageAddressOf(view.block));
    else named(tools, pageAddressOf((view as ViewAttrs | NewRowAttrs).database));
  }
}

/** What a block says, View by View; what goes on in the next line belongs to the one before. */
function linesIn(text: string): Written {
  const block = new Map<string, string>();
  const first = new Map<string, string>();
  const others: Map<string, string>[] = [];
  let last: { of: Map<string, string>; name: string } | undefined;
  for (const line of text.split("\n")) {
    const [, said, value = ""] = /^\s*([a-zA-Z]+)\s*:\s*(.*?)\s*$/.exec(line) ?? [];
    if (said !== undefined) {
      if (said === "tab") others.push(new Map());
      const isOfBlock = said === "database" || said === "kept" || said === hides;
      const name = said === "tab" ? "name" : said;
      if (!isOfBlock && name !== "name" && !isSetting(name)) throw noSuchLine();
      last = { of: isOfBlock ? block : (others.at(-1) ?? first), name };
      last.of.set(name, value);
    } else if (line.trim() !== "") {
      if (last === undefined) throw noSuchLine();
      last.of.set(last.name, `${last.of.get(last.name)} ${line.trim()}`);
    }
  }
  return { block, views: [first, ...others] };
}

const noSuchLine = () =>
  new ToolRefusal(
    `Each line of a View is “database: ” and its address, or one of these with its value as JSON: ${[hides, "name", ...settingNames, "tab"].join(", ")}.`,
  );

/** Whether these words, which a Page doesn't have, are a View's: they go by its Database's setup. */
export const areOfView = (words: string): boolean =>
  /^\s*(```+\s*(?:view|new-row|custom-block)\s*$|database\s*:\s*\/pages\/)/m.test(words) ||
  words.split("\n").some((line) => {
    const name = /^\s*([a-zA-Z]+)\s*:/.exec(line)?.[1] ?? "";
    return name === hides || isSetting(name);
  });

/** Whether a block of Views reads otherwise once its Database is set up as `after`. */
export const readsOtherwise = (
  block: ViewAttrs,
  { before, after }: { before: DatabaseSetup; after: DatabaseSetup },
): boolean =>
  viewsOfBlock(block).some(
    (view) =>
      JSON.stringify(settingsSaid(view, before)) !== JSON.stringify(settingsSaid(view, after)),
  );

const viewLines = (view: ViewInBlock, setup: DatabaseSetup): Lines =>
  new Map<string, string>([
    ...(view.name === null ? [] : [["name", JSON.stringify(view.name)] as const]),
    ...settingsSaid(view, setup),
  ]);
