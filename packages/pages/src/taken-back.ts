// Taking back what one author changed in a text others write in too: Undo of a
// Session's turn (docs/adr/0008-pages-live-in-looms-database.md). It starts from
// what the text was before and after each of the author's changes, finds the
// places they wrote in as the text stands now, and puts back what was there. A
// place someone else has rewritten since stays as they left it, and is named.

import { Fragment, Slice, type Node } from "@tiptap/pm/model";
import { ReplaceStep, StepMap, Transform, type Step } from "@tiptap/pm/transform";
import { align } from "./align.ts";
import { saysBreak } from "./line-break.ts";
import { linkTargetOf, type NameOf } from "./links.ts";
import { differences, stepsBetween } from "./steps-between.ts";
import { customBlockIn } from "./custom-block-in-text.ts";
import { newRowIn } from "./new-row-block.ts";
import { aboutIn, isSameSetUp, settingsPutBack } from "./set-up-steps.ts";
import { viewIn } from "./view-block.ts";
import { tokensOf } from "./words.ts";

/** Changes that came one after the other, all by the author or all by others. */
export interface WrittenRun {
  ours: boolean;
  /** What the text said after them. */
  after: Node;
}

export interface TakenBack {
  /** The smallest steps from what the text says now; none when there is nothing to take back. */
  steps: Step[];
  /** The words of each place that was left alone, as the text says them now. */
  left: string[];
}

/** A place the author wrote in, in the text as far as it was followed. */
interface Place {
  from: number;
  to: number;
  /** What was there before the author. */
  before: Slice;
  /** What the author left there. */
  wrote: Slice;
  /** The lines that are in, or the one it is in, as they said then. */
  lines: string[];
  /** Someone rewrote what is around it, or the author wrote over what someone had changed in it. */
  touched: boolean;
}

/**
 * `start` is what the text said before the first run, and the last run ends with what
 * it says now. `nameOf` says what a link shows, in the words of what is left.
 */
export function takenBack(
  start: Node,
  runs: readonly WrittenRun[],
  nameOf: NameOf = () => "",
): TakenBack {
  let places: Place[] = [];
  let doc = start;
  for (const { ours, after } of runs) {
    places = ours ? written(places, doc, after) : rewritten(places, doc, after);
    doc = after;
  }
  return putBack(doc, places, nameOf);
}

// -- following the places

type Span = { from: number; to: number };

/** What differs between two texts, by its spans in the first, and the way to the second. */
function changesIn(before: Node, after: Node): { spans: Span[]; map: StepMap } {
  const steps = differences(before, after);
  return {
    spans: steps.map(({ from, to }) => ({ from, to })),
    map: new StepMap(steps.flatMap(({ from, to, slice }) => [from, to - from, slice.size])),
  };
}

/** The places after changes by others. What came right beside one isn't part of it. */
function rewritten(places: readonly Place[], before: Node, after: Node): Place[] {
  const { spans, map } = changesIn(before, after);
  return places.map((place) => moved(place, spans, map));
}

function moved(place: Place, spans: readonly Span[], map: StepMap): Place {
  const { from, to } = place;
  const inside = (at: number) => spans.some((span) => span.from < at && at < span.to);
  if (from === to) {
    const at = map.map(from, -1);
    return { ...place, from: at, to: at, touched: place.touched || inside(from) };
  }
  return {
    ...place,
    from: map.map(from, inside(from) ? -1 : 1),
    to: map.map(to, inside(to) ? 1 : -1),
  };
}

const meet = (one: Span, other: Span) => one.from <= other.to && one.to >= other.from;

/** The places after more by the author: new ones, and those it wrote in again as one. */
function written(places: readonly Place[], before: Node, after: Node): Place[] {
  const { spans, map } = changesIn(before, after);
  const intact = (place: Place) =>
    !place.touched && before.slice(place.from, place.to).eq(place.wrote);
  const others: Place[] = [];
  const groups: { from: number; to: number; places: Place[] }[] = [];
  const again = places.filter((place) => {
    const met = spans.some((span) => meet(span, place));
    if (met && intact(place)) return true;
    // Written over by the author once someone had changed it: what they had is put back.
    const over = met && spans.some((span) => span.from < place.to && span.to > place.from);
    others.push({ ...moved(place, spans, map), touched: place.touched || over });
    return false;
  });
  const all = spans.map((span) => ({ ...span, places: [] as Place[] }));
  all.push(...again.map((place) => ({ from: place.from, to: place.to, places: [place] })));
  for (const each of all.toSorted((a, b) => a.from - b.from || a.to - b.to)) {
    const last = groups.at(-1);
    if (last && meet(last, each)) {
      last.to = Math.max(last.to, each.to);
      last.places.push(...each.places);
    } else groups.push(each);
  }
  const ours = groups.map(({ from, to, places: inIt }): Place => {
    const back = new Transform(before);
    // One whose surroundings are gone can't go back: then only this change is taken back.
    for (const place of inIt.toReversed()) replace(back, place, place.before);
    const [start, end] = [map.map(from, -1), map.map(to, 1)];
    return {
      from: start,
      to: end,
      before: back.doc.slice(back.mapping.map(from, -1), back.mapping.map(to, 1)),
      wrote: after.slice(start, end),
      lines: linesAt(after, start, end),
      touched: false,
    };
  });
  return [...others, ...ours].toSorted((a, b) => a.from - b.from || a.to - b.to);
}

// -- putting back what was there

function putBack(now: Node, places: readonly Place[], nameOf: NameOf): TakenBack {
  const standing = places.filter((place) => stands(now, place));
  const isLeft = heldTogether(now, standing);
  const back = new Transform(now);
  const left: { place: Place; going: Span[] }[] = [];
  // The last first, so the places before it stay where they are.
  for (const place of standing.toReversed()) {
    const { from, to, before, touched } = place;
    const setUp = isLeft.has(place) ? settingsBack(now, place) : null;
    if (setUp) {
      replace(back, place, new Slice(Fragment.from(setUp.block), 0, 0));
      if (setUp.left) left.unshift({ place, going: [] });
      continue;
    }
    const going = isLeft.has(place) && !touched ? unchangedBlocks(now, place) : [];
    const goes = !isLeft.has(place) || (from < to && lengthOf(going) === to - from);
    if (goes && replace(back, place, before)) continue;
    left.unshift({ place, going });
    if (goes || going.length === 0) continue;
    for (const span of going.toReversed()) replace(back, span, Slice.empty);
    if (before.size > 0) replace(back, { from, to: from }, before);
  }
  const names = left.map(({ place, going }) => wordsAt(now, back, place, going, nameOf));
  names.push(...places.flatMap((place) => movedAway(now, place)).map(inShort));
  return { steps: stepsBetween(now, back.doc), left: [...new Set(names)] };
}

/** A View or a button the author set up otherwise, and someone else too since: each setting by itself. */
function settingsBack(now: Node, { from, to, before, wrote }: Place) {
  const [was, came, is] = [before, wrote, now.slice(from, to)].map(({ content }) =>
    content.childCount === 1 ? content.firstChild! : null,
  );
  if (!was || !came || !is || !isSameSetUp(was, came) || !isSameSetUp(came, is)) return null;
  return settingsPutBack(is, { before: was, wrote: came });
}

const lengthOf = (spans: readonly Span[]) =>
  spans.reduce((length, { from, to }) => length + to - from, 0);

/** Whether there is anything to take back at a place, or to leave alone. */
const stands = (now: Node, { from, to, before, wrote, touched }: Place): boolean =>
  !wrote.eq(before) && (touched || !now.slice(from, to).eq(before));

/** Lines the author wrote in that someone moved elsewhere: they stay there. */
function movedAway(now: Node, { from, to, wrote, lines }: Place): string[] {
  if (wrote.size === 0) return [];
  const inLine = now.resolve(from).parent.inlineContent;
  if (inLine && from < to) return [];
  const there = inLine ? [] : linesIn(now.slice(from, to).content);
  const missing = lines.filter((line) => !there.some((other) => isSameLine(line, other)));
  if (missing.length === 0) return [];
  // Words in a line: it moved with them, unless they were taken out of it.
  const words = inLine ? firstLine(wrote) : "";
  return linesIn(now.content).filter(
    (line) => line.includes(words) && missing.some((other) => isSameLine(other, line)),
  );
}

/** Whether a line is another, moved and maybe changed: it has most of its words. */
function isSameLine(line: string, other: string): boolean {
  if (line === other) return true;
  const [words, there] = [line, other].map((text) => tokensOf(text).filter((word) => word.trim()));
  return words!.filter((word) => there!.includes(word)).length * 2 > words!.length;
}

const linesAt = (doc: Node, from: number, to: number): string[] => {
  const { parent } = doc.resolve(from);
  return parent.inlineContent ? [parent.textContent] : linesIn(doc.slice(from, to).content);
};

/** What each block of text says, but for the empty ones. */
function linesIn(content: Fragment): string[] {
  const lines: string[] = [];
  content.descendants((node) => {
    if (node.isTextblock && node.textContent.trim() !== "") lines.push(node.textContent);
    return !node.isTextblock;
  });
  return lines;
}

/**
 * The places to leave alone: those someone rewrote, and with them the others in
 * the same sentence. Half a sentence put back would be nobody's.
 */
function heldTogether(now: Node, places: readonly Place[]): Set<Place> {
  const left = new Set(
    places.filter(({ from, to, wrote, touched }) => touched || !now.slice(from, to).eq(wrote)),
  );
  const inOrder = [...places];
  for (const all of [inOrder, inOrder.toReversed()]) {
    let previous: Place | undefined;
    for (const place of all) {
      const wroteOver = previous?.touched && previous.from < place.to && previous.to > place.from;
      if (previous && left.has(previous) && !wroteOver && inOneSentence(now, previous, place)) {
        left.add(place);
      }
      previous = place;
    }
  }
  return left;
}

function inOneSentence(doc: Node, one: Place, other: Place): boolean {
  const [first, second] = one.from <= other.from ? [one, other] : [other, one];
  const [start, end] = [doc.resolve(first.from), doc.resolve(second.to)];
  if (!start.parent.inlineContent || !start.sameParent(end)) return false;
  const [from, to] = [Math.max(first.from, first.to - 1), Math.max(first.to, second.from)];
  return !sentenceEnd.test(doc.textBetween(from, to, "\n", " "));
}

const sentenceEnd = /[.!?…]["'”’)]*\s|\n/;

/** Of blocks the author wrote and someone changed: those that are as the author wrote them. */
function unchangedBlocks(now: Node, { from, to, wrote }: Place): Span[] {
  const there = now.slice(from, to);
  const whole = [there, wrote].every(({ openStart, openEnd }) => openStart + openEnd === 0);
  if (!whole || now.resolve(from).parent.inlineContent) return [];
  return unchangedOf(wrote.content.content, there.content.content, from);
}

const lists = new Set(["bulletList", "orderedList", "taskList"]);

function unchangedOf(wrote: readonly Node[], now: readonly Node[], start: number): Span[] {
  const same = new Set(align(wrote, now, (one, other) => one.eq(other)).map(([, at]) => at));
  let at = start;
  return now.flatMap((node, index) => {
    const from = at;
    at += node.nodeSize;
    if (same.has(index)) return [{ from, to: at }];
    if (!lists.has(node.type.name)) return [];
    const list = wrote.find((other) => other.sameMarkup(node));
    const items = list ? unchangedOf(list.children, node.children, from + 1) : [];
    return lengthOf(items) === node.content.size ? [{ from, to: at }] : items;
  });
}

/** Whether it could be put there; otherwise nothing is changed. */
function replace(back: Transform, { from, to }: Span, slice: Slice): boolean {
  const { doc } = back;
  try {
    const exact = new ReplaceStep(from, to, slice);
    const { doc: next } = exact.apply(doc);
    if (next && isValid(next)) {
      back.step(exact);
      return true;
    }
    if (slice.size > 0) return false;
    // With the last item goes its list, and a text always has a line.
    const wider = new Transform(doc).deleteRange(from, to);
    if (!isValid(wider.doc)) return false;
    for (const step of wider.steps) back.step(step);
    return true;
  } catch {
    return false;
  }
}

function isValid(doc: Node): boolean {
  try {
    doc.check();
    return true;
  } catch {
    return false;
  }
}

// -- naming what stays

const longest = 80;

/** What stays at a place: its sentence, or the first line that doesn't go. */
function wordsAt(
  now: Node,
  back: Transform,
  place: Place,
  going: readonly Span[],
  nameOf: NameOf,
): string {
  const { from, to, wrote, before } = place;
  const $start = back.doc.resolve(back.mapping.map(from, -1));
  const { parent, parentOffset } = $start;
  let words = "";
  if (parent.inlineContent) {
    const end = back.mapping.map(to, 1) - $start.start();
    const text = parent.textBetween(0, parent.content.size, "\n", " ");
    const [first, last] = sentenceAround(text, parentOffset, Math.min(end, text.length));
    words = said(parent, nameOf, first, last);
  } else {
    now.nodesBetween(from, to, (node, at) => {
      if (going.some((span) => span.from <= at && at < span.to)) return false;
      if (node.isTextblock || aboutIn(node)) words ||= said(node, nameOf).trim();
      return words === "";
    });
  }
  words ||= firstLine(wrote, nameOf) || firstLine(before, nameOf);
  return inShort(words);
}

function inShort(words: string): string {
  const short = words.trim().replaceAll(/\s+/g, " ");
  return short.length > longest ? `${short.slice(0, longest).trimEnd()}…` : short;
}

/** What is written there, with the names its links show. */
const said = (node: Node, nameOf: NameOf, from = 0, to = node.content.size): string => {
  const view = viewIn(node);
  if (view) return `the View of ${nameOf({ kind: "page", id: view.database })}`;
  const button = newRowIn(node);
  if (button) return `the button for new rows in ${nameOf({ kind: "page", id: button.database })}`;
  const custom = customBlockIn(node);
  if (custom) return `the Custom block ${nameOf({ kind: "page", id: custom.block })}`;
  return node.isText
    ? node.text!
    : node.textBetween(from, to, "\n", (leaf) => {
        const target = linkTargetOf(leaf);
        return target ? nameOf(target) : saysBreak(leaf);
      });
};

/** Where the sentence starts and ends. */
function sentenceAround(text: string, from: number, to: number): [number, number] {
  const ends = [...text.matchAll(new RegExp(sentenceEnd, "g"))].map(
    ({ index, 0: end }) => index + end.length,
  );
  const start = ends.findLast((end) => end <= from) ?? 0;
  return [start, ends.find((end) => end >= to) ?? text.length];
}

function firstLine({ content }: Slice, nameOf: NameOf = () => ""): string {
  let line = "";
  content.descendants((node) => {
    if (line === "" && (node.isTextblock || node.isText || aboutIn(node)))
      line = said(node, nameOf).trim();
    return line === "";
  });
  return line;
}
