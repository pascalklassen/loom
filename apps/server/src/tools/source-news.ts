// What was changed in the Page a Workspace was started from, its Source, since the
// agent of one of its chats read it. The chat shows that there is something, and the
// person's next message brings it (docs/adr/0002-new-workspace-from-a-source.md).
//
// For each such chat Loom keeps what its agent knows of the Page: as it read it last,
// or was told since, with the changes it made itself. News is whatever Read would say
// otherwise now. So what comes from anyone else counts, an Undo and a Version that was
// brought back too, and what was changed back is none; but a status Loom moved as the
// Workspace started or landed isn't. It is kept in the database, so it holds through a
// restart.

import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { Node } from "@tiptap/pm/model";
import { Mapping, Step } from "@tiptap/pm/transform";
import {
  linkAddressOf,
  pageAddressOf,
  pageTitle,
  type Page,
  type PageContent,
  type RowValues,
} from "@loom/contract";
import {
  linksIn,
  migratePage,
  pageFormat,
  pageSchema,
  readPage,
  stepsBetween,
  type NameOf,
} from "@loom/pages";
import { pageMarkdown } from "@loom/pages/markdown";
import type { Database } from "../db/database.ts";
import type { Databases } from "../databases/databases.ts";
import type { PageChanged, Pages } from "../pages/pages.ts";
import { changedLines } from "./changed-lines.ts";
import { asContent, linkToPage, titleIn } from "./content.ts";
import { valuesAsList } from "./row-values.ts";
import type { Sight } from "./sight.ts";
import { viewWords } from "./views-in-text.ts";

export interface SourceNewsOptions {
  db: Database;
  pages: Pages;
  databases: Databases;
  /** The Page a Session's Workspace was started from, by its id, while that Workspace is open. */
  sourceOf: (sessionId: string) => string | null;
  sight: (sessionId: string) => Sight;
  /** There is news for a Session's agent, or no longer. */
  changed: (sessionId: string) => void;
}

/** What Read says of a Page, but for its place and what comes with others. */
interface Said {
  title: string;
  text: Node;
  values: RowValues;
}

/** What one agent knows. */
interface Known extends Said {
  pageId: string;
}

/** What a message brings the agent. One of the two has to be called, once it is known which. */
export interface TakenNews {
  page: { pageId: string; title: string };
  text: string;
  heard: () => void;
  notHeard: () => void;
}

/** While the person types, this often it is looked whether there is news. */
const lookEveryMs = 500;

const kindInWords = { page: "Page", workspace: "Workspace", chat: "chat" } as const;

export class SourceNews {
  readonly #options: SourceNewsOptions;
  readonly #known = new Map<string, Known>();
  /** The Sessions with news. */
  readonly #there = new Set<string>();
  /** The parts of a long Page an agent has read so far, all of the same text. */
  readonly #reading = new Map<string, { said: Known; parts: Set<number> }>();
  readonly #looking = new Map<string, NodeJS.Timeout>();

  constructor(options: SourceNewsOptions) {
    this.#options = options;
    options.pages.onChanged((changed) => {
      for (const each of changed) this.#onChanged(each);
    });
  }

  /** Takes up what was written down, but for the Workspaces that ended: their chats go no further. */
  start(): void {
    const { db, sourceOf } = this.#options;
    const rows = db.all<{
      session_id: string;
      page_id: string;
      format: number;
      content: Uint8Array;
    }>("SELECT * FROM sources_read");
    const ended: string[] = [];
    for (const { session_id: sessionId, page_id: pageId, format, content } of rows) {
      if (sourceOf(sessionId) !== pageId) {
        ended.push(sessionId);
        continue;
      }
      try {
        const {
          title,
          doc,
          values = {},
        } = JSON.parse(inflateRawSync(content).toString()) as PageContent;
        const text = readPage(migratePage(doc, format));
        this.#known.set(sessionId, { pageId, title, text, values });
      } catch {
        // A newer Loom wrote it. The agent reads the Page again, or hears nothing of it.
        continue;
      }
      if (this.#hasNews(sessionId)) this.#there.add(sessionId);
    }
    if (ended.length === 0 || db.readOnly) return;
    db.write((tx) => {
      for (const id of ended) tx.run("DELETE FROM sources_read WHERE session_id = ?", id);
    });
  }

  /** Whether the Page says something else than the Session's agent knows. */
  isThere(sessionId: string): boolean {
    return this.#there.has(sessionId);
  }

  /** The agent was given one part of a Page's text, as it is now, of so many. */
  hasRead(sessionId: string, pageId: string, part: number, parts: number): void {
    if (this.#options.sourceOf(sessionId) !== pageId) return;
    const said = this.#saidBy(pageId);
    if (!said) return;
    const before = this.#reading.get(sessionId);
    const reading =
      before && isSame(before.said, said) ? before : { said, parts: new Set<number>() };
    reading.parts.add(part);
    // Of a Page it has begun to read, a change to any part is news.
    if (reading.parts.size >= parts || !this.#known.has(sessionId)) this.#learn(sessionId, said);
    if (reading.parts.size >= parts) this.#reading.delete(sessionId);
    else this.#reading.set(sessionId, reading);
    this.#look(sessionId);
  }

  /**
   * What the person's next message has to bring, if there is anything: the agent
   * counts as told from here on. Nothing while the Page is deleted; it may come back.
   */
  take(sessionId: string): TakenNews | undefined {
    const known = this.#known.get(sessionId);
    if (!known) return undefined;
    this.#look(sessionId);
    const page = this.#options.sight(sessionId).source();
    const now = this.#saidBy(known.pageId);
    if (!page || !now || !this.isThere(sessionId)) return undefined;
    const text = this.#inWords(sessionId, known, now);
    this.#known.set(sessionId, now);
    this.#look(sessionId);
    return {
      page: { pageId: page.id, title: pageTitle(page) },
      text,
      heard: () => this.#keep(sessionId),
      notHeard: () => {
        // It may have read the Page meanwhile, in a turn that was under way.
        if (this.#known.get(sessionId) === now) this.#known.set(sessionId, known);
        this.#look(sessionId);
      },
    };
  }

  /** Looks no more, as Loom stops. */
  stop(): void {
    for (const timer of this.#looking.values()) clearTimeout(timer);
    this.#looking.clear();
  }

  #onChanged({ page, edit, by, textBefore }: PageChanged): void {
    for (const [sessionId, known] of this.#known) {
      if (known.pageId !== page.id) continue;
      if (this.#options.sourceOf(sessionId) !== page.id) {
        this.#look(sessionId);
        continue;
      }
      const isOwn = by.kind === "session" && by.sessionId === sessionId;
      // A status Loom moves only says what becomes of the Workspace itself.
      if (edit.type === "value" && (isOwn || by.kind === "loom")) {
        const { [edit.property]: _, ...others } = known.values;
        const values = edit.value === null ? others : { ...others, [edit.property]: edit.value };
        this.#learn(sessionId, { ...known, values });
      }
      if (isOwn) {
        if (edit.type === "title") this.#learn(sessionId, { ...known, title: edit.title });
        if (edit.type === "steps" && textBefore) {
          const steps = edit.steps.map((step) => Step.fromJSON(pageSchema, step));
          this.#learn(sessionId, { ...known, text: withOwn(known.text, textBefore, steps) });
        }
      }
      this.#lookSoon(sessionId);
    }
  }

  #lookSoon(sessionId: string): void {
    if (this.#looking.has(sessionId)) return;
    const timer = setTimeout(() => this.#look(sessionId), lookEveryMs);
    timer.unref();
    this.#looking.set(sessionId, timer);
  }

  /**
   * Works out whether there is news, and says so where that is new. A chat whose Workspace
   * ended, or that is gone for good, knows nothing any more.
   */
  #look(sessionId: string): void {
    clearTimeout(this.#looking.get(sessionId));
    this.#looking.delete(sessionId);
    const known = this.#known.get(sessionId);
    if (known && this.#options.sourceOf(sessionId) !== known.pageId) {
      this.#known.delete(sessionId);
      this.#reading.delete(sessionId);
    }
    const isThere = this.#hasNews(sessionId);
    if (isThere === this.#there.has(sessionId)) return;
    if (isThere) this.#there.add(sessionId);
    else this.#there.delete(sessionId);
    this.#options.changed(sessionId);
  }

  #hasNews(sessionId: string): boolean {
    const known = this.#known.get(sessionId);
    const now = known && this.#saidBy(known.pageId);
    if (!now || isSame(known, now)) return false;
    const [before, after] = this.#asRead(sessionId, known, now);
    return before !== after;
  }

  /** The Page as it is now, also in the Trash; none once it is deleted for good, or unreadable. */
  #saidBy(pageId: string): Known | undefined {
    const { pages, databases } = this.#options;
    const page = this.#page(pageId);
    if (!page) return undefined;
    try {
      return {
        pageId,
        title: page.title,
        text: pages.read(pageId),
        values: databases.values(pageId),
      };
    } catch {
      return undefined;
    }
  }

  #page(pageId: string): Page | undefined {
    const { pages } = this.#options;
    return (
      pages.find(pageId) ?? [...pages.removed().values()].flat().find(({ id }) => id === pageId)
    );
  }

  /** Both as Read would say them now, with the names that other Pages have now. */
  #asRead(sessionId: string, known: Known, now: Known): [string, string] {
    const { databases, sight } = this.#options;
    const page = this.#page(now.pageId)!;
    const linked = sight(sessionId).linked();
    const nameOf = namesSince(sight(sessionId), page, now.text);
    const linkOf = (id: string) =>
      linked.has(id) ? linkToPage(linked.get(id)!) : nameOf({ kind: "page", id });
    const seen = new Set(
      sight(sessionId)
        .pages()
        .map(({ id }) => id),
    );
    const others = page.parentId === null ? null : databases.valuesOfRows(page.parentId);
    /** What the row says while it holds these values, as its Formulas give it now. */
    const asRow = (values: RowValues): string[] => {
      const held = new Map(others).set(page.id, values);
      const worked =
        page.parentId && databases.workedOut(page.parentId, { sees: (id) => seen.has(id), held });
      return worked ? [valuesAsList(worked, page.id, linkOf)] : [];
    };
    const views = viewWords({ sight: sight(sessionId), databases }, () => []);
    const asRead = ({ title, text, values }: Said): string =>
      [`# ${titleIn({ title })}`, ...asRow(values), pageMarkdown(text, nameOf, views)].join("\n\n");
    return [asRead(known), asRead(now)];
  }

  #inWords(sessionId: string, known: Known, now: Known): string {
    const { lines, isAll } = changedLines(...this.#asRead(sessionId, known, now));
    const rest = isAll
      ? ""
      : "\n[Loom: this isn't all that was changed. Read the Page for the rest.]";
    return `[Loom: the Page this Workspace was started from, ${pageAddressOf(now.pageId)}, isn't as you know it anymore: someone else changed it. A line with - was there before, a line with + is there now, and … stands for what is still the same. Take it into account, and read the Page again before you change it.]\n${asContent(lines.join("\n"))}${rest}`;
  }

  #learn(sessionId: string, known: Known): void {
    this.#known.set(sessionId, known);
    this.#keep(sessionId);
  }

  /** Writes down what the Session's agent knows. */
  #keep(sessionId: string): void {
    const { db } = this.#options;
    const known = this.#known.get(sessionId);
    if (!known || db.readOnly) return;
    const { pageId, title, text, values } = known;
    const content = { title, icon: null, doc: text.toJSON(), values } as PageContent;
    db.write((tx) =>
      tx.run(
        `INSERT INTO sources_read (session_id, page_id, format, content) VALUES (?, ?, ?, ?)
         ON CONFLICT (session_id) DO UPDATE SET
           page_id = excluded.page_id, format = excluded.format, content = excluded.content`,
        sessionId,
        pageId,
        pageFormat,
        deflateRawSync(JSON.stringify(content)),
      ),
    );
  }
}

/**
 * What links are called in a Page's text as it was and as it is `now`. What only stood there
 * before may be something the chat has no right to any more, and isn't named.
 */
export function namesSince(sight: Sight, page: Page, now: Node): NameOf {
  const linked = sight.linked();
  const wordsOf = sight.linkWords();
  const standsNow = new Set(linksIn(now).map(linkAddressOf));
  return (to, words) => {
    if (to.kind === "file") return wordsOf(to, words);
    const isNamed =
      to.kind === "page"
        ? linked.has(to.id) || page.linksTo.includes(to.id)
        : standsNow.has(linkAddressOf(to));
    return isNamed ? wordsOf(to, words) : `another ${kindInWords[to.kind]}`;
  };
}

const isSame = (one: Said, other: Said): boolean =>
  one.title === other.title &&
  one.text.eq(other.text) &&
  JSON.stringify(one.values) === JSON.stringify(other.values);

/**
 * The text an agent knows, with its own steps, which it made to the Page as it was:
 * what others changed there in the meantime stays news. A step that has no place in
 * what it knows is left out.
 */
function withOwn(known: Node, before: Node, steps: readonly Step[]): Node {
  let [knows, page] = [known, before];
  for (const step of steps) {
    const toKnown = new Mapping(stepsBetween(page, knows).map((each) => each.getMap()));
    page = step.apply(page).doc ?? page;
    knows = step.map(toKnown)?.apply(knows).doc ?? knows;
  }
  return knows;
}
