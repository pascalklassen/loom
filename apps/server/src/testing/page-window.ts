// Test helper: a window with a Page open, as the web app has one, without a
// screen: the same copy-keeping (`PageSync`) over the real server, with an
// editor state in place of the editor. `at` counts from the text's start.

import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { PageSnapshot } from "@loom/contract";
import { pageCollab, PageSync, readPage, type StoppedBecause } from "@loom/pages";
import type { WsClient } from "./ws-client.ts";

export class PageWindow {
  readonly sync: PageSync;
  /** What it reaches the server over; another one stands for a socket that came back. */
  connection: WsClient;
  title = "";
  stopped: StoppedBecause | null = null;
  #state: EditorState | null = null;

  constructor(connection: WsClient, pageId: string) {
    this.connection = connection;
    const pages = () => this.connection.client.page;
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
    this.sync = new PageSync(
      {
        follow,
        write: (input) => pages().write({ pageId, ...input }),
        changesSince: (version) => pages().changesSince({ pageId, version }),
        update: (input) => pages().update({ pageId, ...input }),
      },
      {
        opened: (page) => this.#open(page),
        titled: (title) => (this.title = title),
        stopped: (why) => (this.stopped = why),
      },
    );
  }

  #open(page: PageSnapshot): void {
    this.title = page.title;
    this.#state = EditorState.create({
      doc: readPage(page.doc),
      plugins: [pageCollab(page.version, this.sync.client)],
    });
    this.sync.attach({
      state: () => this.state,
      dispatch: (tr) => (this.#state = this.state.apply(tr)),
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

  /** Links a Page at the caret. */
  link(pageId: string): void {
    const link = this.state.schema.nodes["pageLink"]!.create({ id: pageId });
    this.#state = this.state.apply(this.state.tr.replaceSelectionWith(link));
    this.sync.typed();
  }

  /** Deletes the first link to a Page. */
  unlink(pageId: string): void {
    const places: number[] = [];
    this.state.doc.descendants((node, at) => {
      if (node.type.name === "pageLink" && node.attrs["id"] === pageId) places.push(at);
    });
    const [at] = places;
    if (at === undefined) throw new Error("The Page has no such link");
    this.#state = this.state.apply(this.state.tr.delete(at, at + 1));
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

  retitle(title: string): void {
    this.title = title;
    this.sync.retitle(title);
  }
}
