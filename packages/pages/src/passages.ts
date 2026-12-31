// An agent's change of a passage: the words it read, and what stands there
// instead, both as Markdown. The passage is looked for in the text as the agent
// knows it, and changed in the text as it is now, in the same place, by the
// smallest steps. If it doesn't read as the agent knows it any more, nothing is
// changed (docs/adr/0008-pages-live-in-looms-database.md).

import { dateAddressOf, dateAt, linkAddressOf, linkTargetAt, type LinesSaid } from "@loom/contract";
import { dateInWords } from "@loom/databases";
import { Fragment, type Node } from "@tiptap/pm/model";
import { Mapping, StepMap, type Step } from "@tiptap/pm/transform";
import type { PageDoc } from "./format.ts";
import { linkTargetOf } from "./links.ts";
import { blocksMarkdown as markdownOf, docOf, readMarkdown, type ViewWords } from "./markdown.ts";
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

export interface Passage {
  /** As the agent read it; absent to add `new` at the end. */
  old?: string | undefined;
  new: string;
}

/** Why a passage isn't changed: it isn't there, stands there more than once, or can't be said in Markdown. */
export type NotReplaced = "missing" | "several" | "changed" | "unsayable";
export class PassageError extends Error {
  readonly why: NotReplaced;

  constructor(why: NotReplaced) {
    super(`The passage is ${why}`);
    this.why = why;
  }
}

/** What a change of a passage did. */
export interface ReplacedPassage {
  steps: Step[];
  /** The whole text with it. */
  after: Node;
  /** The blocks it touched, as they were and as they are, with little of what is around them. */
  shown: { before: PageDoc[]; came: PageDoc[] };
}

/**
 * Changes a passage in `now`, which the agent knows as `known`; answers with that,
 * and with what the agent knows then. Throws `PassageError`.
 */
export function replacePassage(
  known: Node,
  now: Node,
  { old, new: text }: Passage & { old: string },
  views?: ViewWords,
): { now: ReplacedPassage; known: Node } {
  const place = placeOf(known, now, old, views);
  const inKnown = replaced(known, place.known, place.words, text, views);
  return { now: replaced(now, place.now, place.words, text, views), known: inKnown.after };
}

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
export function addAtEnd(doc: Node, text: string, views?: ViewWords): ReplacedPassage {
  const added = readMarkdown(text.replaceAll(/^\s*\n|\s+$/g, ""), views);
  const step = stepAtEnd(doc, added);
  return { steps: [step], after: step.apply(doc).doc!, shown: changedPart([], added) };
}

/** Some of a text's blocks: from the first up to, but without, the second. */
type Run = readonly [number, number];

/** Where the passage stands in both texts, and how it is written there. */
function placeOf(
  known: Node,
  now: Node,
  old: string,
  views?: ViewWords,
): { known: Run; now: Run; words: string } {
  const has = (text: string) => runsOf(known, text, views).length > 0;
  const words = [old, withLinkWords(old)].find(has) ?? [asWritten(old, views)].find(has);
  if (words === undefined) throw new PassageError("missing");
  const [run, ...more] = runsOf(known, words, views);
  if (more.length > 0) throw new PassageError("several");
  // The same blocks now, with whatever was put right beside them.
  const mapping = new Mapping(stepsBetween(known, now).map((step) => step.getMap()));
  const [start, end] = [placeAt(known, run![0]), placeAt(known, run![1])];
  const there = blocksFrom(now, mapping.map(start, -1), mapping.map(end, 1));
  const runs = runsOf(now, words, views, there);
  if (runs.length !== 1) throw new PassageError("changed");
  return { known: run!, now: runs[0]!, words };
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

/** The blocks each match of the words stands in, among those of `within`. */
function runsOf(
  doc: Node,
  words: string,
  views?: ViewWords,
  [first, last]: Run = [0, doc.childCount],
): Run[] {
  if (words === "") return [];
  const { text, starts } = written(doc, [first, last], views);
  const runs: Run[] = [];
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + 1)) {
    const from = starts.findLastIndex((start) => start <= at);
    // The next one starts after an empty line.
    const next = starts.findIndex((start, index) => index > from && start - 2 >= at + words.length);
    runs.push([first + from, next === -1 ? last : first + next]);
  }
  return runs;
}

/** These blocks as Markdown, and where in it each starts. */
function written(
  doc: Node,
  [first, last]: Run,
  views?: ViewWords,
): { text: string; starts: number[] } {
  const parts = blocksMarkdown(doc.children.slice(first, last), views);
  let at = 0;
  const starts = parts.map((part) => {
    const start = at;
    at += part.length + 2;
    return start;
  });
  return { text: parts.join("\n\n"), starts };
}

function replaced(
  doc: Node,
  run: Run,
  words: string,
  instead: string,
  views?: ViewWords,
): ReplacedPassage {
  const blocks = doc.children.slice(...run);
  const { text } = written(doc, run, views);
  const at = text.indexOf(words);
  const put = words.endsWith("\n") ? instead : instead.replace(/\n+$/, "");
  // Both with what Markdown has no place for, so that only what the agent changed differs.
  const [before, target] = withSaid(
    blocks,
    docOf(readMarkdown(text, views)),
    readMarkdown(text.slice(0, at) + put + text.slice(at + words.length), views),
  );
  // What Markdown can't say of these blocks, the steps between the two leave alone;
  // but only if it says the blocks themselves.
  if (!sameShape(before, docOf(blocks))) throw new PassageError("unsayable");
  const all = [...doc.children];
  const start = placeAt(doc, run[0]);
  const steps =
    target.length === 0
      ? stepsBetween(doc, docOf(all.toSpliced(run[0], blocks.length)))
      : stepsBetween(before, docOf(target)).map((step) => step.map(StepMap.offset(start))!);
  let after = doc;
  for (const step of steps) {
    const { doc: next } = step.apply(after);
    if (!next) throw new PassageError("unsayable");
    after = next;
  }
  const count = after.childCount - (doc.childCount - blocks.length);
  const came = after.children.slice(run[0], run[0] + count);
  return { steps, after, shown: changedPart(blocks, target.length === 0 ? [] : came) };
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
function changedPart(before: readonly Node[], came: readonly Node[]): ReplacedPassage["shown"] {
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
