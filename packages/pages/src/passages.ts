// An agent's change of passages: the words it read, and what stands there
// instead, both as Markdown. A passage is looked for in the text as the agent
// knows it, and changed in the text as it is now, in the same place, by the
// smallest steps. If it doesn't read as the agent knows it any more, nothing is
// changed (docs/adr/0008-pages-live-in-looms-database.md).

import { dateAddressOf, dateAt, linkAddressOf, linkTargetAt, type LinesSaid } from "@loom/contract";
import { dateInWords } from "@loom/databases";
import { Fragment, type Node } from "@tiptap/pm/model";
import { Mapping, StepMap, type Step } from "@tiptap/pm/transform";
import type { PageDoc } from "./format.ts";
import { linkTargetOf, type NameOf } from "./links.ts";
import {
  blocksMarkdown as markdownOf,
  docOf,
  readMarkdown,
  wordsMarkdown,
  type ViewWords,
} from "./markdown.ts";
import { unevenTag } from "./section-blocks.ts";
import { stepAtEnd, stepsBetween } from "./steps-between.ts";

/**
 * A link of Loom's own is that link by its address alone: the name of what it leads to
 * may have been changed since, and an agent may have written other words for it.
 */
const linkWords = "Link";
const blocksMarkdown = (blocks: readonly Node[], views?: ViewWords) =>
  markdownOf(blocks, () => linkWords, views);
const withLinkWords = (text: string) =>
  text.replaceAll(/\[(?:\\.|[^\\[\]])*\]\((\/[^\s()\\]+)\)/g, (link, address: string) => {
    const to = linkTargetAt(address);
    const date = dateAt(address);
    // As it is written out, whatever an agent calls the day.
    if (date !== null) return `[${dateInWords(date)}](${dateAddressOf(date)})`;
    return to ? `[${linkWords}](${linkAddressOf(to)})` : link;
  });

/** An excerpt of a text that was written for a change, with the names its links have for a reader. */
export const withLinkNames = (text: string, nameOf: NameOf): string =>
  text.replaceAll(/\[Link\]\((\/[^\s()\\]+)\)/g, (link, address: string) => {
    const to = linkTargetAt(address);
    return to ? `[${wordsMarkdown(nameOf(to))}](${address})` : link;
  });

export interface Passage {
  /** As the agent read it; absent to add `new` at the end. */
  old?: string | undefined;
  new: string;
}
type Replacement = Passage & { old: string };

/**
 * Why a passage isn't changed: it isn't there, stands there more than once, can't be said in
 * Markdown, or would leave a tag without the one that ends or begins it.
 */
export type NotReplaced = "missing" | "several" | "changed" | "unsayable" | "uneven";
export class PassageError extends Error {
  readonly why: NotReplaced;
  /** Which of the passages it is about, counted from 0. */
  readonly nth: number;
  /** Of a missing one: what stands in the text where its words are the closest. */
  readonly closest: Closest | undefined;
  /** Of an uneven one: the tag that stands alone, such as `</details>`. */
  readonly tag: string | undefined;

  constructor(
    why: NotReplaced,
    { nth = 0, closest, tag }: { nth?: number; closest?: Closest | undefined; tag?: string } = {},
  ) {
    super(`The passage is ${why}`);
    this.why = why;
    this.nth = nth;
    this.closest = closest;
    this.tag = tag;
  }
}

/** What a change of passages did. */
export interface ReplacedPassages {
  steps: Step[];
  /** The whole text with it. */
  after: Node;
  /** The blocks it touched, as they were and as they are, with little of what is around them. */
  shown: { before: PageDoc[]; came: PageDoc[] }[];
}

/**
 * Changes passages in `now`, which the agent knows as `known`; answers with that, and with
 * what the agent knows then. They are made at once, so one can write a tag and another the one
 * that ends it. It takes as many from the first on as stand in the text as it is known; one
 * that stands there only after those is for the next call. Throws `PassageError`.
 */
export function replacePassages(
  known: Node,
  now: Node,
  passages: readonly Replacement[],
  views?: ViewWords,
): { took: number; now: ReplacedPassages; known: Node } {
  const places = placesOf(known, now, passages, views);
  const groups = grouped(known, places, views);
  for (const group of groups) {
    const nth = group[0]!.nth;
    const tag = madeUneven(known, group, "known", views);
    if (tag !== null) throw new PassageError("uneven", { nth, tag });
    // Someone else took a tag out between the two.
    if (madeUneven(now, group, "now", views) !== null) throw new PassageError("changed", { nth });
  }
  return {
    took: places.length,
    now: replaced(now, groups, "now", views),
    known: replaced(known, groups, "known", views).after,
  };
}

/** Whether these words stand in a text, once or several times. */
export const standsIn = (doc: Node, old: string, views?: ViewWords): boolean =>
  wordsIn(written(doc, views), old, views) !== undefined;

/** Adds blocks at the end, in the place of an empty last line. */
export function withAtEnd(doc: Node, added: readonly Node[]): Node {
  const blocks = [...doc.children];
  const last = blocks.at(-1)!;
  const endsEmpty = last.isTextblock && last.content.size === 0;
  return docOf([...(endsEmpty ? blocks.slice(0, -1) : blocks), ...added]);
}

/**
 * Adds what an agent says as Markdown at the end. An empty last line stays below it, also
 * in a text that is no more than that line: someone may be typing there, without a
 * connection too, and their words would be gone with it.
 */
export function addAtEnd(doc: Node, text: string, views?: ViewWords): ReplacedPassages {
  const tag = unevenTag(text);
  if (tag !== null) throw new PassageError("uneven", { tag });
  const added = readMarkdown(text.replaceAll(/^\s*\n|\s+$/g, ""), views);
  const step = stepAtEnd(doc, added);
  return { steps: [step], after: step.apply(doc).doc!, shown: [changedPart([], added)] };
}

/** Some of a text's blocks: from the first up to, but without, the second. */
type Run = readonly [number, number];

/** Where a passage stands in one text: its blocks, and how far into their Markdown. */
interface Spot {
  run: Run;
  at: number;
}
interface Place {
  known: Spot;
  now: Spot;
  /** How it is written in both. */
  words: string;
  instead: string;
  nth: number;
}
type Which = "known" | "now";

/** Where the passages stand in both texts, up to the first that stands there only once others are made. */
function placesOf(
  known: Node,
  now: Node,
  passages: readonly Replacement[],
  views?: ViewWords,
): Place[] {
  const text = written(known, views);
  const mapping = new Mapping(stepsBetween(known, now).map((step) => step.getMap()));
  const places: Place[] = [];
  for (const [nth, { old, new: instead }] of passages.entries()) {
    const words = wordsIn(text, old, views);
    const [spot, ...more] = words === undefined ? [] : spotsOf(text, words);
    if (words === undefined || !spot || more.length > 0) {
      // Those before it may put it there, or take the other ones away.
      if (nth > 0) break;
      if (more.length > 0) throw new PassageError("several");
      if (standsIn(now, old, views)) throw new PassageError("changed");
      throw new PassageError("missing", { closest: closestTo(text.text, withLinkWords(old)) });
    }
    // The same blocks now, with whatever was put right beside them.
    const [start, end] = spot.run.map((index) => placeAt(known, index)) as [number, number];
    const there = blocksFrom(now, mapping.map(start, -1), mapping.map(end, 1));
    const spots = spotsOf(written(now, views, there), words);
    if (spots.length !== 1) throw new PassageError("changed", { nth });
    const place = { known: spot, now: spots[0]!, words, instead, nth };
    if (places.some((other) => overlap(text, other, place))) break;
    places.push(place);
  }
  return places;
}

/** How a passage is written in a text that has it. */
const wordsIn = ({ text }: Written, old: string, views?: ViewWords): string | undefined => {
  const has = (words: string) => words !== "" && text.includes(words);
  return [old, withLinkWords(old)].find(has) ?? [asWritten(old, views)].find(has);
};

/** Whether two passages share a letter of the text as it is known. */
function overlap({ starts }: Written, one: Place, other: Place): boolean {
  const from = ({ known: { run, at } }: Place) => starts[run[0]]! + at;
  const until = (place: Place) => from(place) + place.words.length;
  return from(one) < until(other) && from(other) < until(one);
}

/**
 * The places in the text's order, together where they are in the same blocks, or where one
 * alone would leave a tag without its other half.
 */
function grouped(known: Node, places: readonly Place[], views?: ViewWords): Place[][] {
  const groups: Place[][] = [];
  const sorted = places.toSorted(
    (a, b) => a.known.run[0] - b.known.run[0] || a.known.at - b.known.at,
  );
  for (const place of sorted) {
    const last = groups.at(-1);
    const touches = (which: Which) => last && place[which].run[0] < spanOf(last, which)[1];
    if (touches("known") || touches("now")) last!.push(place);
    else if (last && madeUneven(known, last, "known", views) !== null) last.push(place);
    else groups.push([place]);
  }
  return groups;
}

const spanOf = (group: readonly Place[], which: Which): Run => [
  Math.min(...group.map((place) => place[which].run[0])),
  Math.max(...group.map((place) => place[which].run[1])),
];

/** The tag that these changes leave alone; null for none, or where one stood alone before. */
function madeUneven(
  doc: Node,
  group: readonly Place[],
  which: Which,
  views?: ViewWords,
): string | null {
  const { before, after } = textsOf(doc, group, which, views);
  return unevenTag(before) === null ? unevenTag(after) : null;
}

/** The blocks that a group of passages is in, as Markdown, without and with their changes. */
function textsOf(
  doc: Node,
  group: readonly Place[],
  which: Which,
  views?: ViewWords,
): { before: string; after: string } {
  const span = spanOf(group, which);
  const { text, starts } = written(doc, views, span);
  const spots = group
    .map((place) => ({ ...place, from: starts[place[which].run[0] - span[0]]! + place[which].at }))
    .toSorted((a, b) => a.from - b.from);
  let after = "";
  let reached = 0;
  for (const { from, words, instead, nth } of spots) {
    if (from < reached) throw new PassageError("changed", { nth });
    after += text.slice(reached, from);
    after += words.endsWith("\n") ? instead : instead.replace(/\n+$/, "");
    reached = from + words.length;
  }
  return { before: text, after: after + text.slice(reached) };
}

/** What stands in a text where words that aren't in it are the closest to it. */
export interface Closest {
  /** The text there, with a little of what is the same. */
  there: string;
  /** The words from where they differ. */
  asked: string;
}
/** With fewer letters in common the place says nothing. */
const closeEnough = 12;
const shownSame = 60;
const shownOther = 160;

function closestTo(text: string, words: string): Closest | undefined {
  const old = words.trim();
  /** The most letters, from the start or the end, that stand in the text. */
  const inCommon = (part: (length: number) => string): number => {
    let [has, hasNot] = [0, old.length + 1];
    while (hasNot - has > 1) {
      const middle = Math.floor((has + hasNot) / 2);
      if (text.includes(part(middle))) has = middle;
      else hasNot = middle;
    }
    return has;
  };
  const first = inCommon((length) => old.slice(0, length));
  const last = inCommon((length) => old.slice(old.length - length));
  if (Math.max(first, last) < closeEnough) return undefined;
  if (first >= last) {
    const at = text.indexOf(old.slice(0, first)) + first;
    return {
      there: text.slice(Math.max(at - Math.min(shownSame, first), 0), at + shownOther),
      asked: old.slice(first, first + shownSame),
    };
  }
  const from = old.length - last;
  const at = text.indexOf(old.slice(from));
  return {
    there: text.slice(Math.max(at - shownOther, 0), at + Math.min(shownSame, last)),
    asked: old.slice(Math.max(from - shownSame, 0), from),
  };
}

/** As Loom writes it: an agent may write "Q&A" where it read "Q&amp;A". Empty when it says no text. */
function asWritten(old: string, views?: ViewWords): string {
  try {
    return blocksMarkdown(readMarkdown(old, views), views).join("\n\n");
  } catch {
    // Half of a View, for one.
    return "";
  }
}

/** Each place where the words stand. */
function spotsOf({ text, starts, blocks: [first, last] }: Written, words: string): Spot[] {
  const spots: Spot[] = [];
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + 1)) {
    const from = starts.findLastIndex((start) => start <= at);
    // The next one starts after an empty line.
    const next = starts.findIndex((start, index) => index > from && start - 2 >= at + words.length);
    const run = [first + from, next === -1 ? last : first + next] as const;
    spots.push({ run, at: at - starts[from]! });
  }
  return spots;
}

/** Blocks as Markdown, and where in it each starts. */
interface Written {
  text: string;
  starts: number[];
  blocks: Run;
}

/** All of a text, or some of its blocks. */
function written(doc: Node, views?: ViewWords, blocks: Run = [0, doc.childCount]): Written {
  const parts = blocksMarkdown(doc.children.slice(...blocks), views);
  let at = 0;
  const starts = parts.map((part) => {
    const start = at;
    at += part.length + 2;
    return start;
  });
  return { text: parts.join("\n\n"), starts, blocks };
}

/** Changes the last group first, so that the places of those before it stay as they are. */
function replaced(
  doc: Node,
  groups: readonly Place[][],
  which: Which,
  views?: ViewWords,
): ReplacedPassages {
  const all: ReplacedPassages = { steps: [], after: doc, shown: [] };
  const inOrder = groups.toSorted((a, b) => spanOf(a, which)[0] - spanOf(b, which)[0]);
  for (const group of inOrder.toReversed()) {
    const { steps, after, shown } = replacedIn(all.after, group, which, views);
    all.steps.push(...steps);
    all.after = after;
    all.shown.unshift(...shown);
  }
  return all;
}

function replacedIn(
  doc: Node,
  group: readonly Place[],
  which: Which,
  views?: ViewWords,
): ReplacedPassages {
  const run = spanOf(group, which);
  const unsayable = () => new PassageError("unsayable", { nth: group[0]!.nth });
  const blocks = doc.children.slice(...run);
  const text = textsOf(doc, group, which, views);
  // Both with what Markdown has no place for, so that only what the agent changed differs.
  const [before, target] = withSaid(
    blocks,
    docOf(readMarkdown(text.before, views)),
    readMarkdown(text.after, views),
  );
  // What Markdown can't say of these blocks, the steps between the two leave alone;
  // but only if it says the blocks themselves.
  if (!sameShape(before, docOf(blocks))) throw unsayable();
  const all = [...doc.children];
  const start = placeAt(doc, run[0]);
  const steps =
    target.length === 0
      ? stepsBetween(doc, docOf(all.toSpliced(run[0], blocks.length)))
      : stepsBetween(before, docOf(target)).map((step) => step.map(StepMap.offset(start))!);
  let after = doc;
  for (const step of steps) {
    const { doc: next } = step.apply(after);
    if (!next) throw unsayable();
    after = next;
  }
  const count = after.childCount - (doc.childCount - blocks.length);
  const came = after.children.slice(run[0], run[0] + count);
  return { steps, after, shown: [changedPart(blocks, target.length === 0 ? [] : came)] };
}

/**
 * The blocks as they were read from Markdown, before a change and after it, with what
 * the lines said that their links lead to: a link that is written elsewhere is still the
 * person's. Where a change brings one more to the same address, nothing says which one is
 * new. Then neither has the words, and those of the links it leaves alone stay as they are.
 */
function withSaid(
  blocks: readonly Node[],
  before: Node,
  target: readonly Node[],
): [before: Node, target: Node[]] {
  const said = saidByLinks(blocks);
  const after = saidByLinks(target);
  for (const [address, { length }] of after) {
    if (length > (said.get(address)?.length ?? 0)) said.delete(address);
  }
  const fill = (nodes: readonly Node[]): Node[] => {
    const left = new Map([...said].map(([address, words]) => [address, words.values()]));
    const filled = (node: Node): Node => {
      const address = addressOfLines(node);
      const words = address === null ? null : left.get(address)?.next().value;
      if (words) return node.type.create({ ...node.attrs, words }, null, node.marks);
      return node.isLeaf ? node : node.copy(Fragment.from(node.children.map(filled)));
    };
    return nodes.map(filled);
  };
  return [docOf(fill(before.children)), fill(target)];
}

/** The address of a link to lines of a file; null for any other node. */
function addressOfLines(node: Node): string | null {
  const to = linkTargetOf(node);
  return to?.kind === "file" && to.lines ? linkAddressOf(to) : null;
}

/** What each link to lines in these blocks keeps of what they said, in order, by its address. */
function saidByLinks(blocks: readonly Node[]): Map<string, (LinesSaid | null)[]> {
  const said = new Map<string, (LinesSaid | null)[]>();
  const look = (node: Node) => {
    const address = addressOfLines(node);
    if (address !== null) {
      said.set(address, [...(said.get(address) ?? []), node.attrs["words"] as LinesSaid | null]);
    }
    node.children.forEach(look);
  };
  blocks.forEach(look);
  return said;
}

/** Two runs of blocks without those at either end that stayed the same; of a list, its changed items. */
function changedPart(
  before: readonly Node[],
  came: readonly Node[],
): ReplacedPassages["shown"][number] {
  const [went, now] = without(before, came, 0);
  return { before: asJson(went), came: asJson(now) };
}

const asJson = (nodes: readonly Node[]) => nodes.map((node) => node.toJSON() as PageDoc);

/** `atLeast` as many are left on both sides: a list can't be without items. */
function without(
  before: readonly Node[],
  came: readonly Node[],
  atLeast: 0 | 1,
): [readonly Node[], readonly Node[]] {
  const most = Math.min(before.length, came.length);
  let start = 0;
  while (start < most && before[start]!.eq(came[start]!)) start += 1;
  let end = 0;
  while (end < most - start && before.at(-1 - end)!.eq(came.at(-1 - end)!)) end += 1;
  if (atLeast > most - start - end) {
    if (start > 0) start -= 1;
    else end -= 1;
  }
  const [went, now] = [before, came].map((nodes) => nodes.slice(start, nodes.length - end)) as [
    Node[],
    Node[],
  ];
  const [one, other] = [went[0], now[0]];
  if (went.length !== 1 || now.length !== 1 || !one?.sameMarkup(other!)) return [went, now];
  // Of an item, whose first line is a must, all of it stays; and of a table's row.
  if (one.isTextblock || one.type.spec.content?.startsWith("paragraph ")) return [went, now];
  // Nor can a section be without its title, or a column stand alone.
  if (/^(?:tableRow|fold|columns)$/.test(one.type.name)) return [went, now];
  const [inOne, inOther] = without(one.children, other!.children, 1);
  // The numbers of a list go on as they are in the Page.
  const passed = inOne[0] ? one.children.indexOf(inOne[0]) : 0;
  const count = one.attrs["start"];
  const attrs = typeof count === "number" ? { ...one.attrs, start: count + passed } : one.attrs;
  const cut = (nodes: readonly Node[]) => one.type.create(attrs, [...nodes], one.marks);
  return [[cut(inOne)], [cut(inOther)]];
}

/** Whether two texts have the same blocks, and as many letters in each. */
function sameShape(one: Node, other: Node): boolean {
  return (
    // Markdown has headings in a table's first row alone.
    (one.type === other.type || (isCell(one) && isCell(other))) &&
    one.nodeSize === other.nodeSize &&
    (one.isTextblock ||
      (one.childCount === other.childCount &&
        one.children.every((child, index) => sameShape(child, other.child(index)))))
  );
}

const isCell = ({ type }: Node): boolean =>
  type.name === "tableCell" || type.name === "tableHeader";

/** Where a block starts. */
const placeAt = (doc: Node, index: number): number =>
  doc.children.slice(0, index).reduce((at, { nodeSize }) => at + nodeSize, 0);

/** The blocks between two places, whole. */
function blocksFrom(doc: Node, from: number, to: number): Run {
  const [first, last] = [doc.resolve(from), doc.resolve(to)];
  return [first.index(0), last.depth > 0 ? last.indexAfter(0) : last.index(0)];
}
