// Finding words in one open Page or chat: which matches there are, which one the
// person is at, and the marks on the page. The marks are the browser's own
// highlights (`::highlight` in the ui package's find.css), so the page's elements,
// which an editor or React keeps, stay as they are.

import { matchesIn, placesOf, foldText, typedWords, type FoldedText } from "@loom/contract";
import { rangeOf, type DrawnText } from "./drawn-text.ts";

/** A text to find in: its passages in order, whether they are drawn or not. */
export interface TextToFind {
  passages(): readonly FoldedText[];
  /** A passage as it is on the page now, or null while it isn't drawn. */
  drawn(passage: number): DrawnText | null;
  /** The first passage the person sees. */
  firstInSight(): number;
  /** The person goes to this passage: draws it, should it not be. */
  goTo(passage: number): void;
  /** What scrolls it, or most of it. */
  scroller: HTMLElement;
  /** Calls back whenever the words, or what is drawn of them, may have changed. */
  watch(changed: () => void): () => void;
}

export interface Found {
  typed: string;
  /** How many matches there are, or null while too little is typed to look. */
  count: number | null;
  /** The one the person is at, from 0. */
  at: number;
}

interface Match {
  passage: number;
  from: number;
  /** Which of its passage's matches it is. */
  nth: number;
}

/** Room above and below a match, so that it is clear of the bar and the edges. */
const margin = { top: 72, bottom: 32 };

export class Finding {
  readonly #text: TextToFind;
  readonly #unwatch: () => void;
  readonly #listeners = new Set<() => void>();
  #found: Found = { typed: "", count: null, at: 0 };
  #matches: Match[] = [];
  /** Where the person is: the match they came to last, though it may be gone. */
  #here: Match | null = null;
  #marks: Range[] = [];
  #current: Range | null = null;
  #refreshing = 0;
  #going = 0;

  constructor(text: TextToFind) {
    this.#text = text;
    this.#unwatch = text.watch(() => {
      this.#refreshing ||= requestAnimationFrame(() => {
        this.#refreshing = 0;
        this.#look();
      });
    });
  }

  readonly found = (): Found => this.#found;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Looks for other words, from where the person is on. */
  type(typed: string): void {
    this.#here ??= { passage: this.#text.firstInSight(), from: 0, nth: 0 };
    this.#found = { ...this.#found, typed };
    this.#look();
    this.#go(this.#found.at);
  }

  /** Goes to the next match, or to the one before; from the last on to the first. */
  step(by: 1 | -1): void {
    const { length } = this.#matches;
    if (length > 0) this.#go((this.#found.at + by + length) % length);
  }

  /** Takes the marks away. Returns where the match is that the person was at. */
  end(): Range | null {
    const match = this.#current;
    this.#unwatch();
    cancelAnimationFrame(this.#refreshing);
    cancelAnimationFrame(this.#going);
    this.#mark([], null);
    return match;
  }

  #look(): void {
    const { typed } = this.#found;
    const words = typedWords(typed);
    const places = words ? matchesIn(this.#text.passages(), words) : [];
    this.#matches = places.flatMap((inIt, passage) =>
      inIt.map(({ from }, nth) => ({ passage, from, nth })),
    );
    const here = this.#here;
    const next = this.#matches.findIndex(
      ({ passage, from }) =>
        !here || passage > here.passage || (passage === here.passage && from >= here.from),
    );
    // With none from here on, the nearest is the last one before.
    this.#say(words && this.#matches.length, next < 0 ? this.#matches.length - 1 : next);

    const marks: Range[] = [];
    let current: Range | null = null;
    const at = this.#matches[this.#found.at];
    if (words) {
      for (const [passage, inIt] of places.entries()) {
        const drawn = inIt.length > 0 && this.#text.drawn(passage);
        if (!drawn) continue;
        const ranges = placesOf(foldText(drawn.text), words).map((place) => rangeOf(drawn, place));
        if (passage === at?.passage) current = ranges[at.nth] ?? ranges.at(-1) ?? null;
        marks.push(...ranges);
      }
    }
    this.#mark(marks, current);
  }

  #say(count: number | null, at: number): void {
    const before = this.#found;
    this.#found = { typed: before.typed, count, at: Math.max(at, 0) };
    for (const listener of this.#listeners) listener();
  }

  #go(at: number): void {
    cancelAnimationFrame(this.#going);
    const match = this.#matches[at];
    if (!match) return;
    this.#here = match;
    this.#look();
    this.#text.goTo(match.passage);
    // What is drawn on the way there has yet to get its height, so look again until it stays.
    let stayed = 0;
    let tries = 0;
    const look = () => {
      if (this.#current?.startContainer.isConnected) {
        stayed = bringIntoSight(this.#current, this.#text.scroller) ? 0 : stayed + 1;
      } else {
        this.#text.goTo(match.passage);
        this.#look();
      }
      if (stayed < 3 && ++tries < 60) this.#going = requestAnimationFrame(look);
    };
    look();
  }

  #mark(marks: Range[], current: Range | null): void {
    const { all, one } = highlights();
    for (const range of this.#marks) all?.delete(range);
    if (this.#current) one?.delete(this.#current);
    for (const range of marks) all?.add(range);
    if (current) one?.add(current);
    this.#marks = marks;
    this.#current = current;
  }
}

/** The page's marks: every match, and over them the one the person is at. None in a browser without them. */
function highlights(): { all?: Highlight; one?: Highlight } {
  if (typeof Highlight === "undefined") return {};
  return { all: highlight("find", 0), one: highlight("find-current", 1) };
}

function highlight(name: string, priority: number): Highlight {
  const known = CSS.highlights.get(name);
  if (known) return known;
  const made = new Highlight();
  made.priority = priority;
  CSS.highlights.set(name, made);
  return made;
}

/** Scrolls a match to the middle, unless it is in sight. Returns whether it had to. */
function bringIntoSight(range: Range, scroller: HTMLElement): boolean {
  // What scrolls by itself on the way, such as a long line of code or a plan.
  let element = range.startContainer.parentElement;
  let moved = false;
  for (; element && element !== scroller; element = element.parentElement) {
    const [inside, box] = [range.getBoundingClientRect(), element.getBoundingClientRect()];
    if (
      element.scrollWidth > element.clientWidth &&
      (inside.left < box.left || inside.right > box.right)
    ) {
      element.scrollLeft += inside.left - box.left - box.width / 2;
    }
    if (
      element.scrollHeight > element.clientHeight &&
      (inside.top < box.top || inside.bottom > box.bottom) &&
      /auto|scroll/.test(getComputedStyle(element).overflowY)
    ) {
      const before = element.scrollTop;
      element.scrollTop += (inside.top + inside.bottom - box.top - box.bottom) / 2;
      moved ||= element.scrollTop !== before;
    }
  }
  // What stands beside it, such as an open question, needs no more.
  if (!element) return moved;
  const match = range.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (match.top >= view.top + margin.top && match.bottom <= view.bottom - margin.bottom) {
    return moved;
  }
  const before = scroller.scrollTop;
  scroller.scrollTop += (match.top + match.bottom) / 2 - (view.top + view.bottom) / 2;
  return moved || scroller.scrollTop !== before;
}
