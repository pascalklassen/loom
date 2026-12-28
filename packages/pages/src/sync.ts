// Keeps a window's copy of a Page the same as the server's, while both change.
//
// The person's typing makes steps in the window's editor. They are sent against
// the version the window has; when others came first, the window takes those,
// moves its own on top of them (`prosemirror-collab`) and sends again. What
// arrives from elsewhere never moves the person's caret away from its words.
// It knows no DOM and no network: the editor and the server are handed to it.

import { followLive, type LiveEvent, type PageChange, type PageSnapshot } from "@loom/contract";
import type { EditorState, Plugin, Transaction } from "@tiptap/pm/state";
import { Step } from "@tiptap/pm/transform";
import { collab, getVersion, receiveTransaction, sendableSteps } from "prosemirror-collab";
import { pageFormat, readPage } from "./format.ts";

/** What a copy needs of the server, for one Page. Throws while it can't be reached. */
export interface PageServer {
  follow(
    resumeFrom: string | undefined,
    signal: AbortSignal,
  ): AsyncIterable<LiveEvent<PageSnapshot, PageChange>>;
  write(input: {
    client: string;
    version: number;
    steps: { stepType: string }[];
  }): Promise<{ accepted: boolean }>;
  changesSince(version: number): Promise<PageChange[] | null>;
  update(input: { client: string; title: string }): Promise<{ changeId: number }>;
}

/** What the window does with a Page. */
export interface PageWindow {
  /** The Page is here: show it, then `attach` its editor. Again when the copy had to be taken anew. */
  opened(page: PageSnapshot): void;
  /** The title was changed elsewhere. */
  titled(title: string): void;
  /**
   * Nothing more is sent or taken: this build can't read the Page (`outdated`),
   * or the server won't take what was typed (`refused`).
   */
  stopped(why: StoppedBecause): void;
}
export type StoppedBecause = "outdated" | "refused";

/** The editor that shows the text; its state has `pageCollab`'s plugin. */
export interface PageText {
  state(): EditorState;
  dispatch(tr: Transaction): void;
}

/** The editor plugin that tells the steps the server has from those it doesn't. */
export function pageCollab(version: number, client: string): Plugin {
  return collab({ version, clientID: client });
}

/** Typing goes out this often, together. */
const sendEveryMs = 200;
const longestRetryMs = 5000;

export class PageSync {
  /** Names this copy to the server. */
  readonly client = globalThis.crypto.randomUUID();
  readonly #server: PageServer;
  readonly #window: PageWindow;
  #text: PageText | null = null;
  #following = new AbortController();
  /** The highest version heard of. */
  #heard = 0;
  /** The title as of its newest change. */
  #title = { changeId: 0, title: "" };
  /** The title the person typed and that isn't sent, and the one on its way. */
  #typedTitle: string | null = null;
  #sentTitle: string | null = null;
  /** Changes were missed, and have to be asked for. */
  #behind = false;
  #sending = false;
  #failures = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #closing = false;

  constructor(server: PageServer, window: PageWindow) {
    this.#server = server;
    this.#window = window;
    this.#follow();
  }

  /** The editor is there. Whatever changed since the Page was `opened` reaches it now. */
  attach(text: PageText): void {
    this.#text = text;
    if (getVersion(text.state()) < this.#heard) this.#behind = true;
    if (this.#pending()) this.#schedule(0);
  }

  /** The person changed the text. */
  typed(): void {
    this.#schedule();
  }

  /** The person changed the title. */
  retitle(title: string): void {
    this.#typedTitle = title;
    this.#schedule();
  }

  /** The window goes. What it hasn't sent yet still is. */
  close(): void {
    this.#closing = true;
    if (this.#text) {
      // The editor goes with its window; its state lives on until all is sent.
      let state = this.#text.state();
      this.#text = {
        state: () => state,
        dispatch: (tr) => {
          state = state.apply(tr);
        },
      };
    }
    if (this.#pending()) void this.#send();
    else this.#end();
  }

  #follow(): void {
    const following = new AbortController();
    this.#following = following;
    let opened = false;
    void followLive<PageSnapshot, PageChange>(
      (resumeFrom, signal) => this.#server.follow(resumeFrom, signal),
      {
        snapshot: (page) => {
          if (page.format !== pageFormat || !readable(page)) return this.#stop("outdated");
          this.#hearTitle(page);
          this.#heard = page.version;
          if (opened) {
            // A new stream after a gap: only what this copy lacks is taken.
            this.#behind = true;
            return this.#schedule(0);
          }
          opened = true;
          this.#window.opened({ ...page, title: this.#shownTitle() });
        },
        delta: (change) => {
          if (change.edit.type === "title") {
            this.#hearTitle({ changeId: change.id, title: change.edit.title });
            this.#showTitle();
          }
          if (change.edit.type !== "steps") return;
          this.#heard = change.edit.version + change.edit.steps.length;
          if (this.#take([change])) return;
          this.#behind = true;
          this.#schedule(0);
        },
      },
      { signal: following.signal },
    );
  }

  #end(): void {
    clearTimeout(this.#timer);
    this.#following.abort();
  }

  #stop(why: StoppedBecause): void {
    if (this.#following.signal.aborted) return;
    this.#end();
    this.#window.stopped(why);
  }

  /** Whether there is anything to send, or to ask for. */
  #pending(): boolean {
    return (
      this.#typedTitle !== null ||
      this.#sentTitle !== null ||
      (this.#text !== null && (this.#behind || sendableSteps(this.#text.state()) !== null))
    );
  }

  #schedule(ms = sendEveryMs): void {
    if (this.#sending || this.#following.signal.aborted) return;
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      void this.#send();
    }, ms);
  }

  /** Sends what there is, one call at a time, so that everything arrives in order. */
  async #send(): Promise<void> {
    if (this.#sending || this.#following.signal.aborted) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#sending = true;
    let again: number | undefined;
    try {
      await this.#sendTitle();
      await this.#sendSteps();
      this.#failures = 0;
      if (this.#pending()) again = this.#closing ? 0 : sendEveryMs;
      else if (this.#closing) this.#end();
    } catch (error) {
      if (isRefusal(error)) this.#stop("refused");
      again = Math.min(sendEveryMs * 2 ** this.#failures, longestRetryMs);
      this.#failures += 1;
    } finally {
      this.#sending = false;
    }
    if (again !== undefined) this.#schedule(again);
  }

  async #sendSteps(): Promise<void> {
    // Others may come first more than once.
    while (this.#text && !this.#following.signal.aborted) {
      if (this.#behind) {
        this.#behind = false;
        try {
          await this.#catchUp(this.#text);
        } catch (error) {
          this.#behind = true;
          throw error;
        }
        continue;
      }
      const sendable = sendableSteps(this.#text.state());
      if (!sendable) return;
      const edit = {
        version: sendable.version,
        steps: sendable.steps.map((step) => step.toJSON() as { stepType: string }),
      };
      const { accepted } = await this.#server.write({ client: this.client, ...edit });
      if (accepted) {
        this.#take([{ client: this.client, edit: { type: "steps", ...edit } }]);
        return;
      }
      this.#behind = true;
    }
  }

  /** Asks for the changes this copy lacks. */
  async #catchUp(text: PageText): Promise<void> {
    const changes = await this.#server.changesSince(getVersion(text.state()));
    if (changes === null) {
      // This copy can't be carried on: the Page is taken anew.
      this.#following.abort();
      this.#text = null;
      if (!this.#closing) this.#follow();
      return;
    }
    this.#take(changes);
  }

  /** Puts steps the server ordered into the editor; false when some before them are missing. */
  #take(changes: readonly Pick<PageChange, "client" | "edit">[]): boolean {
    if (!this.#text) return true;
    const state = this.#text.state();
    let version = getVersion(state);
    const steps: Step[] = [];
    const clients: string[] = [];
    for (const { client, edit } of changes) {
      if (edit.type !== "steps" || edit.version + edit.steps.length <= version) continue;
      if (edit.version !== version) return false;
      version += edit.steps.length;
      for (const step of edit.steps) {
        try {
          steps.push(Step.fromJSON(state.schema, step));
        } catch {
          // A kind of block this build doesn't know, from a newer one.
          this.#stop("outdated");
          return true;
        }
        clients.push(client ?? "");
      }
    }
    if (steps.length === 0) return true;
    const tr = receiveTransaction(state, steps, clients, { mapSelectionBackward: true });
    // Its own come first, if at all: it sends none before it has all the others.
    const ours = clients.findIndex((client) => client !== this.client);
    if (ours !== -1) tr.setMeta(arrivedMeta, rangesOf(tr, steps.length - ours));
    this.#text.dispatch(tr);
    return true;
  }

  // -- the title: the last one the server hears stands, whole

  async #sendTitle(): Promise<void> {
    if (this.#typedTitle === null) return;
    const title = this.#typedTitle;
    this.#typedTitle = null;
    this.#sentTitle = title;
    try {
      const { changeId } = await this.#server.update({ client: this.client, title });
      this.#hearTitle({ changeId, title });
    } catch (error) {
      this.#typedTitle ??= title;
      throw error;
    } finally {
      this.#sentTitle = null;
    }
    this.#showTitle();
  }

  #hearTitle(heard: { changeId: number; title: string }): void {
    if (heard.changeId >= this.#title.changeId) {
      this.#title = { changeId: heard.changeId, title: heard.title };
    }
  }

  #shownTitle(): string {
    return this.#typedTitle ?? this.#sentTitle ?? this.#title.title;
  }

  /** What the person is typing stands until the server has it. */
  #showTitle(): void {
    if (this.#typedTitle === null && this.#sentTitle === null && !this.#closing) {
      this.#window.titled(this.#title.title);
    }
  }
}

function readable(page: PageSnapshot): boolean {
  try {
    readPage(page.doc);
    return true;
  } catch {
    return false;
  }
}

/** Answers that trying again won't change; signed out, or too many calls, may pass. */
function isRefusal(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return (
    typeof status === "number" && status >= 400 && status < 500 && ![401, 408, 429].includes(status)
  );
}

const arrivedMeta = "loom-arrived";

export interface TextRange {
  from: number;
  to: number;
}

/** Where a transaction brought changes from elsewhere, in the document after it. */
export function arrivedRanges(tr: Transaction): TextRange[] {
  return (tr.getMeta(arrivedMeta) as TextRange[] | undefined) ?? [];
}

/**
 * What the `count` steps from elsewhere changed. A receiving transaction first
 * takes back the steps the server doesn't have, then adds those, then puts the
 * others back.
 */
function rangesOf(tr: Transaction, count: number): TextRange[] {
  const first = (tr.getMeta("rebased") as number | undefined) ?? 0;
  const ranges: TextRange[] = [];
  for (let index = first; index < first + count; index += 1) {
    const after = tr.mapping.slice(index + 1);
    tr.mapping.maps[index]!.forEach((_start, _end, start, end) => {
      const [from, to] = [after.map(start, 1), after.map(end, -1)];
      ranges.push({ from: Math.min(from, to), to: Math.max(from, to) });
    });
  }
  return ranges;
}
