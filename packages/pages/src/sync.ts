// Keeps a window's copy of a Page the same as the server's, while both change.
//
// The person's typing makes steps in the window's editor. They are sent against
// the version the window has; when others came first, the window takes those,
// moves its own on top of them (`prosemirror-collab`) and sends again. What
// arrives from elsewhere never moves the person's caret away from its words.
// It knows no DOM and no network: the editor and the server are handed to it.
//
// Each change it sends has a number, and is sent again as it was until the server
// has answered, so that none is made twice. What waits for longer is kept on the
// device (`UnsentKeeper`), and a later copy, without a window, sends what a window
// that is gone had left (`unsent`).

import { followLive, type LiveEvent, type PageChange, type PageSnapshot } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import { EditorState, type Plugin, type Transaction } from "@tiptap/pm/state";
import { Step } from "@tiptap/pm/transform";
import { collab, getVersion, sendableSteps } from "prosemirror-collab";
import { pageFormat, pageSchema, readPage, type PageDoc } from "./format.ts";
import { receive } from "./receive.ts";
import {
  leftToSend,
  lostIn,
  putBack,
  stepsOnto,
  withSteps,
  type StepJson,
  type Unsent,
} from "./unsent.ts";

/** Names a change, so that one sent twice is made once. */
interface Numbered {
  client: string;
  nth: number;
}

/** What a copy needs of the server, for one Page. Throws while it can't be reached. */
export interface PageServer {
  follow(
    resumeFrom: string | undefined,
    signal: AbortSignal,
  ): AsyncIterable<LiveEvent<PageSnapshot, PageChange>>;
  /** `restoredAt` is that of the snapshot the version goes on from. */
  write(
    input: Numbered & { version: number; restoredAt: number | null; steps: StepJson[] },
  ): Promise<{ accepted: boolean }>;
  /** Without `restoredAt` the caller sees by the text whether the changes fit. */
  changesSince(version: number, restoredAt?: number | null): Promise<PageChange[] | null>;
  update(input: Numbered & { title: string }): Promise<{ changeId: number }>;
  setIcon(input: Numbered & { icon: string | null }): Promise<unknown>;
  endCopy(input: { client: string }): Promise<{ taken: number }>;
}

/** What the window does with a Page. */
export interface PageWindow {
  /** The Page is here: show it, then `attach` its editor. Again when the copy had to be taken anew. */
  opened(page: PageSnapshot): void;
  /** The title was changed elsewhere. */
  titled(title: string): void;
  /** The server has the icon that was picked here. */
  iconSent(icon: string | null): void;
  /** Nothing more is sent or taken. What wasn't sent is still kept. */
  stopped(why: StoppedBecause): void;
}
/**
 * This build can't read the Page (`outdated`), the server won't take what was typed
 * (`refused`), or the Page was deleted for good (`gone`).
 */
export type StoppedBecause = "outdated" | "refused" | "gone";

/** Where the device keeps what one copy hasn't sent. */
export interface UnsentKeeper {
  /** In place of what it kept before. */
  keep(unsent: Unsent): void;
  /** All of it is sent. */
  forget(): void;
  /** The copy is over, and keeps no more. What is still kept is for another one. */
  leave(): void;
}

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
/** What waits for longer than this is kept on the device, and from then on this often. */
const keepAfterMs = 1000;
const keepEveryMs = 250;
/** So many go in one call at most. */
const stepsAtOnce = 1000;

/** The one change on its way, or whose answer was lost: it is sent again as it is. */
type Call = { nth: number } & (
  | { title: string }
  | { icon: string | null }
  | { version: number; steps: readonly Step[] }
);

/** One open copy, as the server knows it, and what it knows of the server's. */
interface Copy {
  client: string;
  /** The number of the last call. */
  nth: number;
  call: Call | null;
  /** The text as the server has it, as far as is known here. */
  base: { doc: Node; version: number; restoredAt: number | null } | null;
}
const newCopy = (base: Copy["base"] = null): Copy => ({
  client: globalThis.crypto.randomUUID(),
  nth: 0,
  call: null,
  base,
});

/** What goes on in a new copy of the Page: what this one, or an earlier one, had left. */
interface Moving {
  unsent: Unsent;
  /** The copy it is from, while its editor may still be typed in. */
  from?: { copy: Copy; text: PageText };
  /** The Page it goes into, once that is here, and the changes that led there. */
  into?: { page: PageSnapshot; taken: number; changes: PageChange[] | null };
}

export class PageSync {
  readonly #server: PageServer;
  readonly #window: PageWindow;
  readonly #keeper: UnsentKeeper | undefined;
  #copy = newCopy();
  #text: PageText | null = null;
  #following = new AbortController();
  #over = false;
  /** The highest version heard of. */
  #heard = 0;
  /** The title as of its newest change. */
  #title = { changeId: 0, title: "" };
  /** When the Loom of the last snapshot had gone back to a backup. */
  #restoredAt: number | null = null;
  /** The title the person typed and the icon they picked, until they are on their way. */
  #typedTitle: string | null = null;
  #pickedIcon: string | null | undefined;
  /** Changes were missed, and have to be asked for. */
  #behind = false;
  #moving: Moving | null = null;
  #sending = false;
  #failures = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #closing = false;
  /** What is still on its way into the text (`hold`). */
  #held = 0;
  /** Whether the device keeps something of this copy. */
  #kept = false;
  #keepTimer: ReturnType<typeof setTimeout> | undefined;
  #merged: Merged = { count: 0, first: undefined, last: undefined, steps: [] };
  /** Who waits for all to be sent. */
  #waiting: ((sent: boolean) => void)[] = [];

  /** With `unsent`, it sends that, which another copy had left, and is over. */
  constructor(
    server: PageServer,
    window: PageWindow,
    { keeper, unsent }: { keeper?: UnsentKeeper; unsent?: Unsent } = {},
  ) {
    this.#server = server;
    this.#window = window;
    this.#keeper = keeper;
    if (unsent) {
      this.#moving = { unsent };
      this.#kept = true;
      this.#closing = true;
      this.#schedule(0);
    } else void this.#follow();
  }

  /** Names this copy to the server. Another one once the Page was `opened` anew. */
  get client(): string {
    return this.#copy.client;
  }

  /** The editor is there. Whatever changed since the Page was `opened` reaches it now. */
  attach(text: PageText): void {
    this.#text = text;
    if (this.#moving?.into) this.#moveIn(text, this.#moving.unsent, this.#moving.into);
    if (this.#over) return;
    if (getVersion(text.state()) < this.#heard) this.#behind = true;
    if (this.#pending()) this.#schedule(0);
  }

  /**
   * What the text goes on from at the server, while that has all that was typed: for a call
   * that says what it is about by its places. Null as long as something isn't sent.
   */
  get asSent(): { version: number; restoredAt: number | null } | null {
    const { base } = this.#copy;
    if (!this.#text || !base || this.#over || this.#hasUnsent()) return null;
    return { version: getVersion(this.#text.state()), restoredAt: base.restoredAt };
  }

  /** The text as it is now, also once the window is closed: for what comes into it late (`hold`). */
  get text(): PageText | null {
    const text = this.#moving?.from?.text ?? this.#text;
    if (!text || this.#over) return null;
    return {
      state: () => text.state(),
      dispatch: (tr) => {
        text.dispatch(tr);
        // An editor says so itself.
        if (this.#closing) this.#changed();
      },
    };
  }

  /**
   * Something is on its way into the text, such as a picture that is being fetched: a
   * window that closes leaves this copy there until what this returns is called.
   */
  hold(): () => void {
    this.#held += 1;
    return () => {
      this.#held -= 1;
      if (this.#closing && !this.#sending) this.#endOnceSent();
    };
  }

  /** The person changed the text. */
  typed(): void {
    this.#changed();
  }

  /** The person changed the title. */
  retitle(title: string): void {
    this.#typedTitle = title;
    this.#changed();
  }

  /** The person picked another icon, or none. */
  pickIcon(icon: string | null): void {
    this.#pickedIcon = icon;
    this.#changed();
  }

  /**
   * Keeps on the device now what isn't sent: the window may be about to go
   * without a word.
   */
  keep(): void {
    clearTimeout(this.#keepTimer);
    this.#keepTimer = undefined;
    if (!this.#keeper || this.#over || !this.#hasUnsent()) return;
    this.#keeper.keep(this.#moving?.unsent ?? this.#unsent(this.#copy, this.#text));
    this.#kept = true;
  }

  /**
   * Sends what there is right now. True once the server has all of it, false as soon as it
   * can't be sent.
   */
  sent(): Promise<boolean> {
    if (this.#over || !this.#hasUnsent()) return Promise.resolve(!this.#hasUnsent());
    const { promise, resolve } = Promise.withResolvers<boolean>();
    this.#waiting.push(resolve);
    void this.#send();
    return promise;
  }

  #tellWhoWaits(sent: boolean): void {
    for (const tell of this.#waiting.splice(0)) tell(sent);
  }

  /** The window goes. What it hasn't sent yet still is. */
  close(): void {
    if (this.#over) return;
    this.#closing = true;
    // The editor goes with its window; its state lives on until all is sent.
    if (this.#moving?.into) this.#attachWithoutEditor(this.#moving.into.page);
    else if (this.#text) this.#text = withoutEditor(this.#text.state());
    if (this.#moving?.from) this.#moving.from.text = withoutEditor(this.#moving.from.text.state());
    this.#endOnceSent();
  }

  #endOnceSent(): void {
    if (this.#pending()) void this.#send();
    else if (this.#held === 0) this.#end();
  }

  #changed(): void {
    const from = this.#moving?.from;
    // Still in the editor that is about to go: its words go along.
    if (from) this.#moving!.unsent = this.#unsent(from.copy, from.text);
    this.#keepSoon();
    this.#schedule();
  }

  #keepSoon(): void {
    if (!this.#keeper || this.#over) return;
    this.#keepTimer ??= setTimeout(() => this.keep(), this.#kept ? keepEveryMs : keepAfterMs);
  }

  /** Follows the Page from now on. Resolves with it as it is, once it is here. */
  #follow(): Promise<PageSnapshot> {
    const following = new AbortController();
    this.#following = following;
    let opened = false;
    return new Promise((resolve) => {
      void followLive<PageSnapshot, PageChange>(
        (resumeFrom, signal) => this.#server.follow(resumeFrom, signal),
        {
          snapshot: (page) => {
            const doc = page.format === pageFormat ? readable(page) : null;
            if (!doc) return this.#stop("outdated");
            // The titles heard of until then count no more, nor do their numbers.
            if (page.restoredAt !== this.#restoredAt) this.#title = { changeId: 0, title: "" };
            this.#restoredAt = page.restoredAt;
            this.#hearTitle(page);
            this.#heard = page.version;
            if (opened) {
              // A new stream after a gap: only what this copy lacks is taken.
              this.#behind = true;
              return this.#schedule(0);
            }
            opened = true;
            resolve(page);
            if (this.#moving) return;
            this.#copy.base = { doc, version: page.version, restoredAt: page.restoredAt };
            this.#window.opened({ ...page, title: this.#shownTitle() });
          },
          delta: (change) => {
            if (change.edit.type === "title") {
              this.#hearTitle({ changeId: change.id, title: change.edit.title });
              this.#showTitle();
            }
            if (change.edit.type !== "steps") return;
            this.#heard = change.edit.version + change.edit.steps.length;
            if (this.#moving) return;
            if (this.#take([change])) return;
            this.#behind = true;
            this.#schedule(0);
          },
        },
        { signal: following.signal },
      );
    });
  }

  #end(): void {
    if (this.#over) return;
    this.#over = true;
    clearTimeout(this.#timer);
    clearTimeout(this.#keepTimer);
    this.#following.abort();
    this.#keeper?.leave();
    this.#tellWhoWaits(!this.#hasUnsent());
  }

  #stop(why: StoppedBecause): void {
    if (this.#over) return;
    this.keep();
    this.#end();
    this.#window.stopped(why);
  }

  /** Whether there is anything to send, or to ask for. */
  #pending(): boolean {
    if (this.#moving) return !this.#moving.into;
    return this.#hasUnsent() || (this.#text !== null && this.#behind);
  }

  #hasUnsent(): boolean {
    return (
      this.#moving !== null ||
      this.#copy.call !== null ||
      this.#typedTitle !== null ||
      this.#pickedIcon !== undefined ||
      (this.#text !== null && sendableSteps(this.#text.state()) !== null)
    );
  }

  #schedule(ms = sendEveryMs): void {
    if (this.#sending || this.#over) return;
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      void this.#send();
    }, ms);
  }

  /** Sends what there is, one call at a time, so that everything arrives in order. */
  async #send(): Promise<void> {
    if (this.#sending || this.#over) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#sending = true;
    let again: number | undefined;
    try {
      await this.#sendAll();
      this.#failures = 0;
      if (!this.#hasUnsent()) this.#tellWhoWaits(true);
      if (this.#pending()) again = this.#closing ? 0 : sendEveryMs;
      else if (this.#closing && this.#held === 0) this.#end();
    } catch (error) {
      this.#tellWhoWaits(false);
      const refused = refusalOf(error);
      if (refused) this.#stop(refused);
      // No need to wait any longer: it can't be sent now.
      else if (!this.#kept) this.keep();
      again = Math.min(sendEveryMs * 2 ** this.#failures, longestRetryMs);
      this.#failures += 1;
    } finally {
      this.#sending = false;
    }
    if (again !== undefined) this.#schedule(again);
  }

  async #sendAll(): Promise<void> {
    while (!this.#over) {
      if (this.#moving) {
        if (this.#moving.into) return;
        await this.#moveOn(this.#moving);
        continue;
      }
      if (this.#behind && this.#text) {
        // Others may come first more than once.
        this.#behind = false;
        try {
          await this.#catchUp(this.#text);
        } catch (error) {
          this.#behind = true;
          throw error;
        }
        continue;
      }
      this.#copy.call ??= this.#nextCall();
      const { call } = this.#copy;
      if (!call) return this.#nowSent();
      // What is kept has to say which one is on its way.
      if (this.#kept) this.keep();
      await this.#make(call);
      this.#nowSent();
    }
  }

  /** The device keeps no longer what the server has. */
  #nowSent(): void {
    clearTimeout(this.#keepTimer);
    this.#keepTimer = undefined;
    if (this.#hasUnsent()) return this.#keepSoon();
    if (this.#kept) this.#keeper?.forget();
    this.#kept = false;
  }

  #nextCall(): Call | null {
    const nth = this.#copy.nth + 1;
    let call: Call | null = null;
    if (this.#typedTitle !== null) {
      call = { nth, title: this.#typedTitle };
      this.#typedTitle = null;
    } else if (this.#pickedIcon !== undefined) {
      call = { nth, icon: this.#pickedIcon };
      this.#pickedIcon = undefined;
    } else {
      const sendable = this.#text && sendableSteps(this.#text.state());
      if (sendable) {
        call = { nth, version: sendable.version, steps: sendable.steps.slice(0, stepsAtOnce) };
      }
    }
    if (call) this.#copy.nth = nth;
    return call;
  }

  /** Makes the call. When it throws, it is made again, the same. */
  async #make(call: Call): Promise<void> {
    const name = { client: this.client, nth: call.nth };
    if ("title" in call) {
      const { title } = call;
      const { changeId } = await this.#server.update({ ...name, title });
      this.#hearTitle({ changeId, title });
      this.#copy.call = null;
      this.#showTitle();
    } else if ("icon" in call) {
      await this.#server.setIcon({ ...name, icon: call.icon });
      this.#copy.call = null;
      if (this.#pickedIcon === undefined) this.#window.iconSent(call.icon);
    } else {
      const edit = { version: call.version, steps: call.steps.map(toJson) };
      const { restoredAt } = this.#copy.base!;
      const { accepted } = await this.#server.write({ ...name, ...edit, restoredAt });
      if (accepted) this.#take([{ client: this.client, edit: { type: "steps", ...edit } }]);
      else this.#behind = true;
      if (this.#copy.call === call) this.#copy.call = null;
    }
  }

  /** Asks for the changes this copy lacks. */
  async #catchUp(text: PageText): Promise<void> {
    const { restoredAt } = this.#copy.base!;
    const changes = await this.#server.changesSince(getVersion(text.state()), restoredAt);
    // This copy can't be carried on: the Page is taken anew, and what was typed goes along.
    if (changes !== null) return void this.#take(changes);
    const copy = this.#copy;
    this.#moving = { unsent: this.#unsent(copy, text), from: { copy, text } };
    this.#text = null;
  }

  // -- into a copy taken anew

  /**
   * Ends the copy it was typed in, so that nothing of it can still arrive, and takes
   * the Page as it is now. Done again from the start when the server can't be reached.
   */
  async #moveOn(moving: Moving): Promise<void> {
    if (moving.unsent.format > pageFormat) return this.#stop("outdated");
    const { taken } = await this.#server.endCopy({ client: moving.unsent.client });
    this.#following.abort();
    const page = await this.#follow();
    const { text } = leftToSend(moving.unsent, taken);
    const since = text ? await this.#server.changesSince(text.version) : [];
    const changes = since && since.filter(({ edit }) => !isPast(edit, page.version));
    if (this.#over) return;
    moving.into = { page, taken, changes };
    const { version, restoredAt } = page;
    this.#copy = newCopy({ doc: readPage(page.doc), version, restoredAt });
    if (this.#closing) return this.#attachWithoutEditor(page);
    const { title } = leftToSend(moving.unsent, taken);
    this.#window.opened({ ...page, title: this.#typedTitle ?? title ?? this.#title.title });
  }

  #attachWithoutEditor({ doc, version }: PageSnapshot): void {
    const plugins = [pageCollab(version, this.client)];
    this.attach(withoutEditor(EditorState.create({ doc: readPage(doc), plugins })));
  }

  /** The new copy is there: what the last one had left is typed into it. */
  #moveIn(text: PageText, unsent: Unsent, { page, taken, changes }: NonNullable<Moving["into"]>) {
    const left = leftToSend(unsent, taken);
    let steps: Step[] = [];
    try {
      const now = readPage(page.doc);
      if (left.text) steps = stepsOnto(now, left.text, changes, unsent.format);
    } catch {
      // It stays as it is on the device, to copy.
      return this.#stop("refused");
    }
    this.#moving = null;
    this.#typedTitle ??= left.title ?? null;
    if (this.#pickedIcon === undefined) this.#pickedIcon = left.icon;
    const { schema, tr } = text.state();
    const typed = steps.map((step) => Step.fromJSON(schema, toJson(step)));
    if (typed.length > 0) text.dispatch(withSteps(tr, typed).setMeta("addToHistory", false));
    if (this.#hasUnsent()) this.keep();
    else this.#nowSent();
  }

  /** What a copy has that the server hasn't said it has. */
  #unsent({ client, call, base }: Copy, text: PageText | null): Unsent {
    const restoredAt = base ? base.restoredAt : this.#restoredAt;
    const called = this.#shownTitle();
    const unsent: Unsent = { format: pageFormat, client, called, restoredAt };
    const title = this.#typedTitle ?? (call && "title" in call ? call.title : null);
    if (title !== null) unsent.title = title;
    const icon =
      this.#pickedIcon === undefined && call && "icon" in call ? call.icon : this.#pickedIcon;
    if (icon !== undefined) unsent.icon = icon;
    if (call && !("steps" in call)) unsent.sending = call;
    const state = text?.state();
    const sendable = state && sendableSteps(state);
    if (!sendable || !base) return unsent;
    const { doc, version } = base;
    const onTheWay = call && "steps" in call ? call.steps : [];
    const first = merge(onTheWay);
    this.#merged = mergeOn(this.#merged, sendable.steps.slice(onTheWay.length));
    unsent.text = {
      version,
      before: doc.toJSON() as PageDoc,
      steps: [...first, ...this.#merged.steps].map(toJson),
      after: state.doc.toJSON() as PageDoc,
    };
    if (call && "steps" in call) {
      const after = withStepsOf(onTheWay, doc);
      unsent.sending = {
        nth: call.nth,
        steps: first.length,
        version: version + onTheWay.length,
        after: after.toJSON() as PageDoc,
      };
    }
    return unsent;
  }

  // -- what the server has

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
    const tr = receive(state, steps, clients, { mapSelectionBackward: true });
    // Its own come first, if at all: it sends none before it has all the others.
    const ours = clients.findIndex((client) => client !== this.client);
    // What was typed long ago may be in a passage that someone deleted since.
    const lost = this.#kept && ours !== -1 ? lostIn(state, tr, ours) : [];
    if (ours !== -1) tr.setMeta(arrivedMeta, rangesOf(tr, steps.length - ours));
    const copy = this.#copy;
    if (copy.base) {
      copy.base = { ...copy.base, doc: withStepsOf(steps, copy.base.doc), version };
    }
    // It is there, or others came first and it never will be.
    if (copy.call && "steps" in copy.call) copy.call = null;
    this.#text.dispatch(tr);
    if (lost.length > 0) this.#text.dispatch(putBack(this.#text.state().tr, lost));
    return true;
  }

  // -- the title: the last one the server hears stands, whole

  #hearTitle(heard: { changeId: number; title: string }): void {
    if (heard.changeId >= this.#title.changeId) {
      this.#title = { changeId: heard.changeId, title: heard.title };
    }
  }

  /** The title typed here, until the server has it. */
  #ownTitle(): string | null {
    const { call } = this.#copy;
    return this.#typedTitle ?? (call && "title" in call ? call.title : null);
  }

  #shownTitle(): string {
    return this.#ownTitle() ?? this.#title.title;
  }

  #showTitle(): void {
    if (this.#ownTitle() === null && !this.#closing) this.#window.titled(this.#title.title);
  }
}

/** An editor's state without its editor. */
function withoutEditor(state: EditorState): PageText {
  return {
    state: () => state,
    dispatch: (tr) => {
      state = state.apply(tr);
    },
  };
}

const toJson = (step: Step) => step.toJSON() as StepJson;

/** The text after an editor's steps, which are in that editor's own copy of the schema. */
const withStepsOf = (steps: readonly Step[], doc: Node): Node =>
  steps.reduce((each, step) => Step.fromJSON(pageSchema, toJson(step)).apply(each).doc!, doc);

/** Whether a change to the text was made after this version. */
const isPast = (edit: PageChange["edit"], version: number) =>
  edit.type === "steps" && edit.version >= version;

/** The first `count` of the steps to send, in as few as they can be. */
interface Merged {
  count: number;
  first: Step | undefined;
  last: Step | undefined;
  steps: readonly Step[];
}

/** Goes on from what was merged before, so that hours of typing are not gone through at each letter. */
function mergeOn(before: Merged, all: readonly Step[]): Merged {
  const { count } = before;
  const goesOn = count > 0 && all[0] === before.first && all[count - 1] === before.last;
  const steps = goesOn ? merge(all.slice(count), before.steps) : merge(all);
  return { count: all.length, first: all[0], last: all.at(-1), steps };
}

/** Letters typed one after the other become one step. */
function merge(steps: readonly Step[], onto: readonly Step[] = []): Step[] {
  const merged = [...onto];
  for (const step of steps) {
    const both = merged.at(-1)?.merge(step);
    if (both) merged[merged.length - 1] = both;
    else merged.push(step);
  }
  return merged;
}

/** The text, or null when this build can't read it. */
function readable(page: PageSnapshot): Node | null {
  try {
    return readPage(page.doc);
  } catch {
    return null;
  }
}

/** Why trying again won't help, or null when it may: signed out, or too many calls, may pass. */
function refusalOf(error: unknown): StoppedBecause | null {
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status !== "number" || status < 400 || status >= 500) return null;
  if ([401, 408, 429].includes(status)) return null;
  if (status === 404) return "gone";
  // Another Loom, or another copy, has gone on from here: a reload sends the rest.
  return status === 409 ? "outdated" : "refused";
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
