// Test helper: a window with a Page open, as the web app has one, without a
// screen: the same copy-keeping (`PageSync`) over the real server, with an
// editor state in place of the editor. `at` counts from the text's start.
// A `Device` keeps what isn't sent; its connection can be cut in either direction.

import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { LinkTarget, PageSnapshot } from "@loom/contract";
import {
  dateValueIn,
  linkNode,
  linksIn,
  linkTargetOf,
  pageCollab,
  pageSchema,
  pagesLinkedIn,
  PageSync,
  type PageServer,
  type StoppedBecause,
  type Unsent,
} from "@loom/pages";
import type { WsClient } from "./ws-client.ts";

/**
 * What becomes of a call: it goes through, doesn't arrive, its answer is lost,
 * nothing is heard of it, or the window is gone before any of that.
 */
export type Line = "good" | "cut" | "answers-lost" | "silent" | "gone";

/** What a device keeps of its windows, as JSON, by the window. */
export class Device {
  readonly kept = new Map<string, string>();
  /** The windows and senders that still are, by their key: nobody else sends what they keep. */
  readonly #held = new Map<string, () => Line>();

  keeper(key: string, line: () => Line) {
    this.#held.set(key, line);
    return {
      keep: (unsent: Unsent) => {
        if (line() !== "gone") this.kept.set(key, JSON.stringify(unsent));
      },
      forget: () => {
        if (line() !== "gone") this.kept.delete(key);
      },
      leave: () => void this.#held.delete(key),
    };
  }

  /** What is kept, read. */
  get unsent(): Unsent[] {
    return [...this.kept.values()].map((json) => JSON.parse(json) as Unsent);
  }

  /** Sends what windows that are gone had left of a Page, as Loom does when it is opened. */
  sendGone(connection: WsClient, pageId: string, line: () => Line = () => "good") {
    const isHeld = (key: string) => (this.#held.get(key)?.() ?? "gone") !== "gone";
    return [...this.kept]
      .filter(([key]) => !isHeld(key))
      .map(([key, unsent]) => {
        const sender: { sync?: PageSync; stopped: StoppedBecause | null } = { stopped: null };
        sender.sync = new PageSync(
          serverOver(() => connection, pageId, line),
          {
            opened: () => {},
            titled: () => {},
            iconSent: () => {},
            stopped: (why) => (sender.stopped = why),
          },
          { keeper: this.keeper(key, line), unsent: JSON.parse(unsent) as Unsent },
        );
        return sender;
      });
  }
}

/** A Page's server over a real connection, which may be another one each time. */
function serverOver(connection: () => WsClient, pageId: string, line: () => Line): PageServer {
  const pages = () => connection().client.page;
  // Left, it is only read no further: a cancel sent as the socket closes is an
  // error of the socket's, outside any test.
  async function* follow(resumeFrom: string | undefined, signal: AbortSignal) {
    const left = new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("The window left the Page")));
    });
    left.catch(() => {});
    const events = (await pages().subscribe({ pageId }, { lastEventId: resumeFrom }))[
      Symbol.asyncIterator
    ]();
    for (;;) {
      const next = await Promise.race([events.next(), left]);
      if (next.done) return;
      yield next.value;
    }
  }
  const through = async <T>(call: () => Promise<T>): Promise<T> => {
    const never = () => new Promise<T>(() => {});
    if (line() === "gone" || line() === "silent") return never();
    if (line() === "cut") throw new Error("There is no connection");
    const answer = await call();
    if (line() === "gone") return never();
    if (line() === "answers-lost") throw new Error("The answer was lost");
    return answer;
  };
  return {
    follow,
    write: (input) => through(() => pages().write({ pageId, ...input })),
    changesSince: (version, restoredAt) =>
      through(() => pages().changesSince({ pageId, version, restoredAt })),
    update: (input) => through(() => pages().update({ pageId, ...input })),
    setIcon: (input) => through(() => pages().setIcon({ pageId, ...input })),
    endCopy: (input) => through(() => pages().endCopy({ pageId, ...input })),
  };
}

export class PageWindow {
  readonly sync: PageSync;
  /** What it reaches the server over; another one stands for a socket that came back. */
  connection: WsClient;
  title = "";
  /** The last icon picked here that the server took. */
  icon: string | null = null;
  stopped: StoppedBecause | null = null;
  #state: EditorState | null = null;

  /** How its calls fare. What it hears of others comes over `connection` all the same. */
  line: Line = "good";

  constructor(connection: WsClient, pageId: string, device = new Device()) {
    this.connection = connection;
    const line = () => this.line;
    this.sync = new PageSync(
      serverOver(() => this.connection, pageId, line),
      {
        opened: (page) => this.#open(page),
        titled: (title) => (this.title = title),
        iconSent: (icon) => (this.icon = icon),
        stopped: (why) => (this.stopped = why),
      },
      { keeper: device.keeper(crypto.randomUUID(), line) },
    );
  }

  /** A reload, or a closed tab: the device keeps what there is, and nothing more happens here. */
  reload(): void {
    this.sync.keep();
    this.line = "gone";
  }

  #open(page: PageSnapshot): void {
    this.title = page.title;
    this.#state = EditorState.create({
      // An editor makes a schema of its own.
      doc: new Schema(pageSchema.spec).nodeFromJSON(page.doc),
      plugins: [pageCollab(page.version, this.sync.client)],
    });
    this.sync.attach({
      state: () => this.state,
      dispatch: (tr) => {
        this.#state = this.state.apply(tr);
        // As the web app's editor does, whoever made the change.
        if (tr.docChanged) this.sync.typed();
      },
    });
  }

  get isOpen(): boolean {
    return this.#state !== null;
  }

  get state(): EditorState {
    if (!this.#state) throw new Error("The Page isn't open yet");
    return this.#state;
  }

  /** The words of each block, one line each. */
  get text(): string {
    return this.state.doc.textBetween(0, this.state.doc.content.size, "\n");
  }

  /** The Pages it links to, in no order. */
  get links(): string[] {
    return pagesLinkedIn(this.state.doc);
  }

  /** What it links to, Pages and all else. */
  get linkTargets(): LinkTarget[] {
    return linksIn(this.state.doc);
  }

  putCaret(at: number): void {
    this.#state = this.state.apply(
      this.state.tr.setSelection(TextSelection.create(this.state.doc, at)),
    );
  }

  /** The words before the caret in its block. */
  get beforeCaret(): string {
    const { $head } = this.state.selection;
    return $head.parent.textBetween(0, $head.parentOffset);
  }

  /** Types at the caret, as fast as a program can. */
  type(words: string): void {
    for (const letter of words) this.#state = this.state.apply(this.state.tr.insertText(letter));
    this.sync.typed();
  }

  /** `Enter` in a paragraph. */
  newLine(): void {
    this.#state = this.state.apply(this.state.tr.split(this.state.selection.head));
    this.sync.typed();
  }

  /** Puts a picture or a file, as JSON, at the end. */
  insert(block: object): void {
    const node = this.state.schema.nodeFromJSON(block);
    this.#state = this.state.apply(this.state.tr.insert(this.state.doc.content.size, node));
    this.sync.typed();
  }

  /** Deletes the first block of a kind. */
  eraseBlock(kind: string): void {
    let from: number | undefined;
    this.state.doc.forEach((node, at) => {
      if (node.type.name === kind) from ??= at;
    });
    if (from === undefined) throw new Error(`The Page has no ${kind}`);
    this.#state = this.state.apply(
      this.state.tr.delete(from, from + this.state.doc.nodeAt(from)!.nodeSize),
    );
    this.sync.typed();
  }

  /** Puts a link at the caret: to a Page by its id, or to anything else. */
  link(to: string | LinkTarget): void {
    const target = typeof to === "string" ? { kind: "page" as const, id: to } : to;
    const link = linkNode(this.state.schema, target);
    this.#state = this.state.apply(this.state.tr.replaceSelectionWith(link));
    this.sync.typed();
  }

  /** Deletes the first link to a Page, or to anything else. */
  unlink(to: string | LinkTarget): void {
    const link = JSON.stringify(typeof to === "string" ? { kind: "page", id: to } : to);
    const places: number[] = [];
    this.state.doc.descendants((node, at) => {
      if (JSON.stringify(linkTargetOf(node)) === link) places.push(at);
    });
    const [at] = places;
    if (at === undefined) throw new Error("The Page has no such link");
    this.#state = this.state.apply(this.state.tr.delete(at, at + 1));
    this.sync.typed();
  }

  /** Deletes the first Date in the text. */
  eraseDate(): void {
    const places: number[] = [];
    this.state.doc.descendants((node, at) => {
      if (dateValueIn(node) !== null) places.push(at);
    });
    this.#state = this.state.apply(this.state.tr.delete(places[0]!, places[0]! + 1));
    this.sync.typed();
  }

  /** Deletes the words where they first stand in one stretch of text. */
  erase(words: string): void {
    const places: number[] = [];
    this.state.doc.descendants((node, at) => {
      const from = node.text?.indexOf(words) ?? -1;
      if (from !== -1) places.push(at + from);
    });
    const [from] = places;
    if (from === undefined) throw new Error(`The Page doesn't say “${words}”`);
    this.#state = this.state.apply(this.state.tr.delete(from, from + words.length));
    this.sync.typed();
  }

  /** Deletes the first line without words. */
  eraseEmptyLine(): void {
    let from: number | undefined;
    this.state.doc.forEach((node, at) => {
      if (node.content.size === 0) from ??= at;
    });
    if (from === undefined) throw new Error("Every line has words");
    this.#state = this.state.apply(this.state.tr.delete(from, from + 2));
    this.sync.typed();
  }

  retitle(title: string): void {
    this.title = title;
    this.sync.retitle(title);
  }
}
