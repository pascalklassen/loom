// Pages for the stories, and a server for them that lives in the story: it puts
// changes in order and passes them on as Loom's does, for what is written in the
// story and for what `elsewhere` changes.

import type {
  CardColour,
  LiveEvent,
  Page,
  PageChange,
  PageContent,
  PageEdit,
  PageSnapshot,
} from "@loom/contract";
import {
  emptyPage,
  pageFormat,
  readPage,
  stepAtEnd,
  stepsBetween,
  type PageDoc,
  type PageServer,
} from "@loom/pages";
import type { QueryClient } from "@tanstack/react-query";
import type { Node } from "@tiptap/pm/model";
import { Step, Transform } from "@tiptap/pm/transform";
import { pagesQuery, showIcon } from "./pages-query.ts";

const minute = 60_000;
const now = Date.now();

export const pageIds = {
  plan: "9a000000-0000-4000-8000-000000000001",
  untitled: "9a000000-0000-4000-8000-000000000002",
  long: "9a000000-0000-4000-8000-000000000003",
  workspace: "9a000000-0000-4000-8000-000000000004",
};

export function samplePage(id: string, title: string, age: number, more: Partial<Page> = {}): Page {
  return {
    id,
    projectId: "loom",
    workspaceId: null,
    parentId: null,
    // The newest on top.
    position: age,
    title,
    icon: null,
    database: false,
    wide: false,
    linksTo: [],
    createdAt: now - age * minute,
    updatedAt: now - age * minute,
    ...more,
  };
}

export type Block = PageDoc;
const text = (words: string): Pick<Block, "content"> =>
  words === "" ? {} : { content: [{ type: "text", text: words }] };
export const line = (words: string): Block => ({ type: "paragraph", ...text(words) });
export const heading = (level: 1 | 2 | 3, words: string): Block => ({
  type: "heading",
  attrs: { level },
  ...text(words),
});
/** Items by their words, each with the lists in it after them. */
const list = (type: "bulletList" | "orderedList", ...items: [string, ...Block[]][]): Block => ({
  type,
  content: items.map(([words, ...inside]) => ({
    type: "listItem",
    content: [line(words), ...inside],
  })),
});
export const checklist = (...items: [string, boolean, ...Block[]][]): Block => ({
  type: "taskList",
  content: items.map(([words, checked, ...inside]) => ({
    type: "taskItem",
    attrs: { checked },
    content: [line(words), ...inside],
  })),
});
export const bullets = (...items: [string, ...Block[]][]): Block => list("bulletList", ...items);
export const numbers = (...items: [string, ...Block[]][]): Block => list("orderedList", ...items);
/** Lines by their words, and lists. */
const linesOf = (inside: (string | Block)[]): Block[] =>
  inside.map((each) => (typeof each === "string" ? line(each) : each));
export const quote = (...inside: (string | Block)[]): Block => ({
  type: "blockquote",
  content: linesOf(inside),
});
export const callout = (icon: string, ...inside: (string | Block)[]): Block => ({
  type: "callout",
  attrs: { icon },
  content: linesOf(inside),
});
export const code = (language: string | null, ...lines: string[]): Block => ({
  type: "codeBlock",
  attrs: { language },
  ...text(lines.join("\n")),
});
/** Rows of words, the first one the headings. */
export const table = (...rows: string[][]): Block => ({
  type: "table",
  content: rows.map((cells, index) => ({
    type: "tableRow",
    content: cells.map((words) => ({
      type: index === 0 ? "tableHeader" : "tableCell",
      content: [line(words)],
    })),
  })),
});
/** A section that folds, by its title. */
export const fold = (title: string, ...inside: Block[]): Block => ({
  type: "fold",
  content: [{ type: "foldTitle", ...text(title) }, ...inside],
});
/** One whose title is as large as a heading. */
export const foldingHeading = (level: 1 | 2 | 3, title: string, ...inside: Block[]): Block => ({
  type: "fold",
  content: [{ type: "foldTitle", attrs: { level }, ...text(title) }, ...inside],
});
export const columns = (...all: Block[][]): Block => ({
  type: "columns",
  content: all.map((content) => ({ type: "column", content })),
});
/** Tabs by their names, each with what is in it. */
export const tabs = (...all: [title: string, content: Block[], icon?: string][]): Block => ({
  type: "tabs",
  content: all.map(([title, content, icon]) => ({
    type: "tab",
    attrs: { title, icon: icon ?? null },
    content,
  })),
});
/** Blocks in a box with this look of their Page's. */
export const inLook = (look: string, ...content: Block[]): Block => ({
  type: "styled",
  attrs: { look },
  content,
});
/** Words in a line with this look of their Page's. */
export const wordsInLook = (look: string, words: string): Block => ({
  type: "text",
  text: words,
  marks: [{ type: "looking", attrs: { look } }],
});
/** Blocks that stand in every Page with one of this id. */
export const synced = (id: string, ...content: Block[]): Block => ({
  type: "synced",
  attrs: { id },
  content,
});
/** Blocks in a card, of a colour or not. */
export const card = (colour: CardColour | null, ...content: Block[]): Block => ({
  type: "card",
  attrs: { colour },
  content,
});
/** Columns of these widths, in twelfths. */
export const wideColumns = (widths: number[], ...all: Block[][]): Block => ({
  ...columns(...all),
  attrs: { widths },
});
type Look = "bold" | "italic" | "strike" | "code" | "highlight";
export const looking = (words: string, ...looks: Look[]): Block => ({
  type: "text",
  text: words,
  marks: looks.map((type) => ({ type })),
});
export const website = (words: string, href: string): Block => ({
  type: "text",
  text: words,
  marks: [{ type: "link", attrs: { href } }],
});
export const linkTo = (pageId: string): Block => ({ type: "pageLink", attrs: { id: pageId } });
/** A Date in a line, by its value. */
export const dated = (value: string): Block => ({ type: "date", attrs: { value } });
/** An equation in a line, and one as a block. */
export const equation = (tex: string): Block => ({ type: "equation", attrs: { tex } });
export const equationBlock = (tex: string): Block => ({ type: "equationBlock", attrs: { tex } });
/** A line of words that look different, and of links. */
export const lineWith = (...parts: (string | Block)[]): Block => ({
  type: "paragraph",
  content: parts.map((part) => (typeof part === "string" ? { type: "text", text: part } : part)),
});
/** A line whose last words lead to a website. */
export const linked = (before: string, words: string, href: string): Block =>
  lineWith(before, website(words, href));
export const divider: Block = { type: "horizontalRule" };
export const docOf = (...content: NonNullable<PageDoc["content"]>): PageDoc => ({
  type: "doc",
  content,
});

/** Every kind of block so far. */
export const everyBlock = docOf(
  line(
    "Loom opens one page at a time. This one says what the first version of Pages has, and what waits.",
  ),
  heading(1, "What a Page holds"),
  line("A title, and under it any number of blocks. Each sign at the start of a line makes one."),
  heading(2, "Lists"),
  list(
    "bulletList",
    ["Bullets, for what has no order", list("bulletList", ["One in another, moved in with Tab"])],
    [
      "A second one, long enough to run on to the next line so that its words stay clear of the bullet",
    ],
  ),
  list("orderedList", ["Numbers, for what is done in turn"], ["They count by themselves"]),
  heading(3, "A checklist"),
  checklist(
    ["Try it on the phone", true],
    ["Write with two windows open", false, checklist(["Both in the same paragraph", false])],
    ["Pull the plug, and see what is left", false],
  ),
  quote(
    "The palest ink is better than the best memory.",
    "Said of notebooks, and long enough here to run on to a second line of the column it stands in.",
  ),
  callout(
    "💡",
    "Keep the first line short.",
    "A callout can have more than one, and this second one runs on for long enough to show how it lines up under the first.",
  ),
  code(
    "typescript",
    "/** The words of a Page, a line for each block. */",
    "export function wordsOf(page: Page): string {",
    '  return page.blocks.map(({ text }) => text).join("\\n");',
    "}",
  ),
  table(
    ["Kind", "Made by"],
    ["Callout", "/callout"],
    ["Code", "Three backticks and a space, or /code"],
  ),
  fold("What waits", line("Comments, and a Page that two people write on.")),
  columns(
    [heading(3, "On the left"), line("Columns stand side by side where there is room.")],
    [heading(3, "On the right"), line("On a phone this one comes under the other.")],
  ),
  linked("Where all of this was decided: ", "the ticket", "https://github.com/pascalklassen/loom"),
  divider,
  line("Everything is kept as it is typed."),
);

/** The words of a long Page. */
export const longText = docOf(
  ...Array.from({ length: 12 }, (_, index) => [
    heading(1, `Week ${index + 1}`),
    line(
      "The beds along the fence came first. Beans need something to climb, so they stand behind the peas, and the row nearest the path is kept for what gets picked every day.",
    ),
    line("What was left of the compost went on the squash."),
  ]).flat(),
);

/**
 * Every Page's server in a story, by its id; one that isn't there yet has the
 * Page's title from the list, and no text. As Loom does, they pass each new
 * title on to the list, which the tree and the top bar read.
 */
export class SamplePageServers {
  readonly #servers = new Map<string, SamplePageServer>();
  readonly #queryClient: QueryClient;

  /** Those of a story, by its cache. */
  static readonly #all = new WeakMap<QueryClient, SamplePageServers>();
  static readonly in = (queryClient: QueryClient): SamplePageServers =>
    this.#all.get(queryClient) ?? new SamplePageServers(queryClient);

  constructor(queryClient: QueryClient) {
    this.#queryClient = queryClient;
    SamplePageServers.#all.set(queryClient, this);
  }

  put(pageId: string, server: SamplePageServer): SamplePageServer {
    this.#servers.set(pageId, server);
    server.onRetitled = (title) =>
      this.#queryClient.setQueryData(pagesQuery.queryKey, (pages) =>
        pages?.map((page) =>
          page.id === pageId ? { ...page, title, updatedAt: Date.now() } : page,
        ),
      );
    server.onIcon = (icon) => showIcon(this.#queryClient, pageId, icon);
    return server;
  }

  readonly of = (pageId: string): SamplePageServer =>
    this.#servers.get(pageId) ?? this.put(pageId, new SamplePageServer(this.#listed(pageId)));

  /** Remembers each text as it is now, and has it again. */
  textsNow(): () => void {
    const texts = [...this.#servers.values()].map((server) => [server, textAt(server)] as const);
    return () => {
      for (const [server, doc] of texts) server.restoreElsewhere({ title: server.title, doc });
    };
  }

  #listed(pageId: string): string {
    const pages = this.#queryClient.getQueryData(pagesQuery.queryKey);
    return pages?.find(({ id }) => id === pageId)?.title ?? "";
  }
}

export const textAt = (server: SamplePageServer): PageDoc => server.doc.toJSON() as PageDoc;

/** A server with one Page's text. */
export class SamplePageServer implements PageServer {
  #title: string;
  #doc: Node;
  readonly #changes: PageChange[] = [];
  #version = 0;
  readonly #watching = new Set<(change: PageChange) => void>();
  /** Hears each new title, whoever gave it. */
  onRetitled: (title: string) => void = () => {};
  /** Hears each new icon. */
  onIcon: (icon: string | null) => void = () => {};
  /** The next answers to `write`, before it takes any: an error to throw. */
  readonly refusals: Error[] = [];
  /** Whether it can be reached. What it says by itself, `follow`, arrives all the same. */
  reachable = true;
  /** Whether the Page was deleted for good. */
  isGone = false;
  readonly #format: number;

  constructor(title: string, doc: PageDoc = emptyPage(), format = pageFormat) {
    this.#title = title;
    this.#doc = readPage(doc);
    this.#format = format;
  }

  /** The text as the server has it, a line for each block. */
  get text(): string {
    return this.#doc.textBetween(0, this.#doc.content.size, "\n");
  }

  get doc(): Node {
    return this.#doc;
  }

  get title(): string {
    return this.#title;
  }

  /** Someone else types these words at `at`, on another device say; at the text's end unless told. */
  typeElsewhere(words: string, at = this.#doc.content.size - 1): void {
    const { steps } = new Transform(this.#doc).insert(at, this.#doc.type.schema.text(words));
    this.#add("elsewhere", steps);
  }

  /** A quick note goes to the end, as the server adds it. */
  noteElsewhere(words: string): void {
    const { paragraph } = this.#doc.type.schema.nodes;
    this.#add("elsewhere", [
      stepAtEnd(this.#doc, [paragraph!.create(null, this.#doc.type.schema.text(words))]),
    ]);
  }

  /** Blocks from another Page go to the end. */
  addElsewhere(blocks: PageDoc): void {
    this.#add("elsewhere", [stepAtEnd(this.#doc, readPage(blocks).children)]);
  }

  /** Someone goes back to this: the title and the text become what they were. */
  restoreElsewhere({ title, doc }: PageContent): void {
    const steps = stepsBetween(this.#doc, readPage(doc));
    if (steps.length > 0) this.#add("elsewhere", steps);
    this.retitleElsewhere(title);
  }

  retitleElsewhere(title: string): void {
    void this.update({ client: "elsewhere", title });
  }

  async *follow(
    _resumeFrom: string | undefined,
    signal: AbortSignal,
  ): AsyncGenerator<LiveEvent<PageSnapshot, PageChange>> {
    const waiting: PageChange[] = [];
    let wake: (() => void) | undefined;
    const hear = (change: PageChange) => {
      waiting.push(change);
      wake?.();
    };
    this.#watching.add(hear);
    signal.addEventListener("abort", () => wake?.());
    let seq = 0;
    try {
      yield {
        type: "snapshot",
        stream: "story",
        seq,
        data: {
          changeId: this.#changes.length,
          title: this.#title,
          format: this.#format,
          doc: this.#doc.toJSON() as PageSnapshot["doc"],
          version: this.#version,
          restoredAt: null,
        },
      };
      while (!signal.aborted) {
        const change = waiting.shift();
        if (change) yield { type: "delta", stream: "story", seq: (seq += 1), data: change };
        else await new Promise<void>((resolve) => (wake = resolve));
      }
    } finally {
      this.#watching.delete(hear);
    }
  }

  async write({ client, version, steps }: Parameters<PageServer["write"]>[0]) {
    this.#answer();
    const refusal = this.refusals.shift();
    if (refusal) throw refusal;
    if (version !== this.#version) return { accepted: false };
    this.#add(
      client,
      steps.map((step) => Step.fromJSON(this.#doc.type.schema, step)),
    );
    return { accepted: true };
  }

  async changesSince(version: number) {
    this.#answer();
    return this.#changes.filter(({ edit }) => edit.type === "steps" && edit.version >= version);
  }

  async update({ client, title }: Omit<Parameters<PageServer["update"]>[0], "nth">) {
    this.#answer();
    const before = this.#title;
    this.#title = title;
    this.onRetitled(title);
    return { changeId: this.#keep(client, { type: "title", title, before }) };
  }

  async setIcon({ icon }: Parameters<PageServer["setIcon"]>[0]) {
    this.#answer();
    this.onIcon(icon);
  }

  async endCopy() {
    this.#answer();
    return { taken: 0 };
  }

  #answer(): void {
    if (!this.reachable) throw new TypeError("Failed to fetch");
    if (this.isGone) throw Object.assign(new Error("There's no such Page"), { status: 404 });
  }

  #add(client: string, steps: readonly Step[]): void {
    for (const step of steps) this.#doc = step.apply(this.#doc).doc!;
    const version = this.#version;
    this.#version += steps.length;
    this.#keep(client, {
      type: "steps",
      version,
      steps: steps.map((step) => step.toJSON() as { stepType: string }),
    });
  }

  #keep(client: string, edit: PageEdit): number {
    const id = this.#changes.length + 1;
    const change: PageChange = { id, at: Date.now(), by: { kind: "person" }, client, edit };
    this.#changes.push(change);
    for (const hear of this.#watching) hear(change);
    return id;
  }
}
