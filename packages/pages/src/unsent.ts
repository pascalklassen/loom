// What an open copy of a Page has that the server hasn't said it has: how it is
// kept on the device, how it gets into the Page as that is by then, and its words,
// to copy where that can't be. All of it is JSON.

import type { PageChange } from "@loom/contract";
import { dateInWords } from "@loom/databases";
import type { Node } from "@tiptap/pm/model";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { Mapping, Step } from "@tiptap/pm/transform";
import { collab, sendableSteps } from "prosemirror-collab";
import {
  migratePage,
  pageFormat,
  pageMigrations,
  pageSchema,
  pageText,
  readPage,
  type PageDoc,
  type PageMigration,
} from "./format.ts";
import { attachmentOf, type FileAttrs, type PictureAttrs } from "./attachment-blocks.ts";
import { embedIn } from "./embed-block.ts";
import { dateValueOf } from "./dates-in-text.ts";
import { equationOf } from "./equations.ts";
import { markedChanges } from "./marked-changes.ts";
import { linkedBy, type NameOf } from "./links.ts";
import { receive } from "./receive.ts";
import { stepsBetween } from "./steps-between.ts";
import { aboutIn } from "./set-up-steps.ts";

export type StepJson = { stepType: string };

/** What was typed into the text. */
export interface TypedText {
  /** The version `before` is, and what the Page said then. */
  version: number;
  before: PageDoc;
  /** What leads from there to `after`: what this copy says. */
  steps: StepJson[];
  after: PageDoc;
}

/** The one change that was sent and not answered: whether the server has it isn't known. */
export type Sending = { nth: number } & (
  | { title: string }
  | { icon: string | null }
  /** The first `steps` of the typed ones, and what the Page says with them, at `version`. */
  | { steps: number; version: number; after: PageDoc }
);

export interface Unsent {
  /** The version of the format its documents are in. */
  format: number;
  /** The open copy it was typed in, as the server knows it. */
  client: string;
  /** What the Page was called there, to name it once it is gone. */
  called: string;
  /** When Loom had last gone back to a backup then; not in what an older build kept. */
  restoredAt?: number | null;
  title?: string;
  icon?: string | null;
  text?: TypedText;
  sending?: Sending;
}

/** What is left to send, once it is known how many changes of its copy the server took. */
export function leftToSend({ sending, ...unsent }: Unsent, taken: number): Unsent {
  if (!sending || sending.nth > taken) return unsent;
  const { title, icon, text, ...rest } = unsent;
  const left: Unsent = { ...rest };
  // What was changed again since is still to send.
  if (title !== undefined && !("title" in sending && sending.title === title)) left.title = title;
  if (icon !== undefined && !("icon" in sending && sending.icon === icon)) left.icon = icon;
  if (text && "steps" in sending) {
    const steps = text.steps.slice(sending.steps);
    const { version, after: before } = sending;
    if (steps.length > 0) left.text = { version, before, steps, after: text.after };
  } else if (text) left.text = text;
  return left;
}

/**
 * The steps that put what was typed into the Page as it is `now`, beside what others
 * wrote meanwhile. `changes` are theirs since the version it was typed on, or null
 * when they aren't kept any more: then the two texts say what they did.
 */
export function stepsOnto(
  now: Node,
  { before, steps, after }: TypedText,
  changes: readonly PageChange[] | null,
  format = pageFormat,
  migrations: readonly PageMigration[] = pageMigrations,
): Step[] {
  const was = readPage(migratePage(before, format, migrations));
  const sameFormat = migrations.length + 1 === format;
  const ours = sameFormat
    ? steps.map((step) => Step.fromJSON(pageSchema, step))
    : wordSteps(was, readPage(migratePage(after, format, migrations)));
  return moved(was, ours, stepsIn(changes, was, now) ?? wordSteps(was, now));
}

/** The steps that do to the text as it is `now` what led from `before` to `after`, beside what others did to it. */
export const stepsBeside = (now: Node, before: Node, after: Node): Step[] =>
  now.eq(before)
    ? stepsBetween(before, after)
    : moved(before, wordSteps(before, after), wordSteps(before, now));

/** `ours` as they are to be made after `theirs`, both of which start at `was`. */
function moved(was: Node, ours: readonly Step[], theirs: readonly Step[]): Step[] {
  let state = EditorState.create({ doc: was, plugins: [collab({ version: 0, clientID: "ours" })] });
  state = state.apply(withSteps(state.tr, ours));
  const theirNames = theirs.map(() => "theirs");
  const taken = receive(state, theirs, theirNames);
  const lost = lostIn(state, taken);
  state = state.apply(taken);
  state = state.apply(putBack(state.tr, lost));
  return [...(sendableSteps(state)?.steps ?? [])];
}

export function withSteps(tr: Transaction, steps: readonly Step[]): Transaction {
  for (const step of steps) tr.step(step);
  return tr;
}

/** Their steps one by one, when they do lead from the one text to the other. */
function stepsIn(changes: readonly PageChange[] | null, was: Node, now: Node): Step[] | null {
  try {
    const steps = (changes ?? []).flatMap(({ edit }) =>
      edit.type === "steps" ? edit.steps.map((step) => Step.fromJSON(pageSchema, step)) : [],
    );
    let doc: Node | null = was;
    for (const step of steps) doc = doc && step.apply(doc).doc;
    return doc?.eq(now) ? steps : null;
  } catch {
    return null;
  }
}

/**
 * Leads from one text to the other word by word, so that what is typed between two
 * words that changed keeps its place.
 */
function wordSteps(before: Node, after: Node): Step[] {
  const { doc, marks } = markedChanges(before, after);
  const { tr } = EditorState.create({ doc: before });
  try {
    let added = marks.reduce(
      (all, { kind, from, to }) => all + (kind === "added" ? to - from : 0),
      0,
    );
    // The last first, so the places of those before it stay as they are.
    for (const { kind, from, to } of marks.toReversed()) {
      if (kind === "added") {
        added -= to - from;
        tr.replace(from - added, from - added, doc.slice(from, to));
      } else tr.delete(from - added, to - added);
    }
    if (tr.doc.eq(after)) return tr.steps;
  } catch {
    // They don't fit one by one.
  }
  return stepsBetween(before, after);
}

// -- words whose place is gone

/** Blocks that were typed in, each with the place where it stood. */
export type Lost = { at: number; block: Node }[];

/**
 * The blocks typed in here whose words `received`, which moves the unsent steps of
 * `state` onto those of others, leaves out: someone deleted what was around them.
 * And the pictures, files, websites, Views and buttons put in here, unless the text still holds the same one.
 * The first `taken` of those steps are among what was received.
 */
export function lostIn(state: EditorState, received: Transaction, taken = 0): Lost {
  const ours = sendableSteps(state)?.steps.slice(taken) ?? [];
  const { doc } = state;
  const lost = new Map<number, Node>();
  for (const { from, to } of typedRanges(ours)) {
    const [start, end] = [received.mapping.map(from, 1), received.mapping.map(to, -1)];
    if (said(doc, from, to).trim() === "") continue;
    if (end > start && said(received.doc, start, end) === said(doc, from, to)) continue;
    for (const { node, at } of textblocksIn(doc, from, to)) lost.set(at, node);
    doc.nodesBetween(from, Math.min(to, doc.content.size), (node, at) => {
      if (isApart(node) && !holds(received.doc, node)) lost.set(at, node);
    });
  }
  return [...lost].map(([at, node]) => {
    const place = received.doc.resolve(received.mapping.map(at, -1));
    return { at: place.depth === 0 ? place.pos : place.after(1), block: node };
  });
}

/** Whether a block is something of its own, which no words can stand for. */
const isApart = (node: Node): boolean =>
  attachmentOf(node) !== null || aboutIn(node) !== null || embedIn(node) !== null;

function holds(doc: Node, block: Node): boolean {
  const file = attachmentOf(block);
  let found = false;
  doc.descendants((node) => {
    found ||= file ? attachmentOf(node)?.id === file.id : node.eq(block);
    return !found;
  });
  return found;
}

const said = (doc: Node, from: number, to: number) => doc.textBetween(from, to, "\n", () => "￼");

/** Puts them back as lines of their own, and pictures, files, Views and buttons as they are, where they stood. */
export function putBack(tr: Transaction, lost: Lost): Transaction {
  const { schema } = tr.doc.type;
  const { paragraph } = schema.nodes;
  for (const { at, block } of lost) {
    const place = tr.mapping.map(at, 1);
    if (isApart(block)) {
      tr.insert(place, block);
      continue;
    }
    const { content, textContent } = block;
    const words = paragraph!.validContent(content) ? content : schema.text(textContent);
    tr.insert(place, paragraph!.create(null, words));
  }
  return tr;
}

/** Where the steps put something, in the document after them. */
function typedRanges(steps: readonly Step[]): { from: number; to: number }[] {
  const mapping = new Mapping(steps.map((step) => step.getMap()));
  const ranges: { from: number; to: number }[] = [];
  mapping.maps.forEach((map, index) => {
    const after = mapping.slice(index + 1);
    map.forEach((_start, _end, start, end) => {
      const [from, to] = [after.map(start, 1), after.map(end, -1)];
      if (to <= from) return;
      // Letters typed one after the other are one stretch.
      const last = ranges.at(-1);
      if (last && last.to === from) last.to = to;
      else ranges.push({ from, to });
    });
  });
  return ranges;
}

/** The blocks of text that some of this is in. */
function textblocksIn(doc: Node, from: number, to: number): { node: Node; at: number }[] {
  const found: { node: Node; at: number }[] = [];
  doc.nodesBetween(from, Math.min(to, doc.content.size), (node, at) => {
    if (!node.isTextblock) return true;
    const some = Math.max(from, at + 1) < Math.min(to, at + node.nodeSize - 1);
    if (some && said(node, 0, node.content.size).trim() !== "") found.push({ node, at });
    return false;
  });
  return found;
}

// -- to copy

/**
 * What was typed, as plain lines: the title, then each block of the text that was
 * typed in, whole. `nameOf` says what a link shows.
 */
export function wordsToCopy(
  { title, text }: Pick<Unsent, "title" | "text">,
  nameOf: NameOf,
): string {
  const lines = title?.trim() ? [title.trim()] : [];
  if (text) lines.push(...typedLines(text, nameOf));
  return lines.join("\n");
}

function typedLines({ before, steps, after }: TypedText, nameOf: NameOf): string[] {
  try {
    const doc = pageSchema.nodeFromJSON(after);
    const read = steps.map((step) => Step.fromJSON(pageSchema, step));
    const lines = new Map<number, string>(newCaptions(before, doc));
    for (const { from, to } of typedRanges(read)) {
      for (const { node, at } of textblocksIn(doc, from, to)) lines.set(at, pageText(node, nameOf));
    }
    return [...lines].toSorted(([a], [b]) => a - b).map(([, line]) => line);
  } catch {
    // Written by a build that knows more, or fewer, kinds of block: all it says.
    return linesOf(after, nameOf);
  }
}

type Block = PageDoc | NonNullable<PageDoc["content"]>[number];
/** The captions that were written, each with the place of its picture. */
function newCaptions(before: PageDoc, after: Node): [number, string][] {
  const old = new Set<string>();
  const each = ({ type, attrs, content }: Block) => {
    const { id, caption } = (attrs ?? {}) as Partial<PictureAttrs>;
    if (type === "picture") old.add(`${id} ${caption}`);
    content?.forEach(each);
  };
  each(before);
  const written: [number, string][] = [];
  after.descendants((node, at) => {
    if (node.type.name !== "picture") return;
    const { id, caption } = node.attrs as PictureAttrs;
    if (caption && !old.has(`${id} ${caption}`)) written.push([at, caption]);
  });
  return written;
}

function linesOf(node: Block, nameOf: NameOf): string[] {
  const inside = node.content ?? [];
  const words = inside.map(({ type, text, attrs }) => {
    const to = linkedBy(type, attrs);
    if (to) return nameOf(to);
    const date = dateValueOf(type, attrs);
    if (date !== null) return dateInWords(date);
    return equationOf(type, attrs) ?? (type === "hardBreak" ? "\n" : text);
  });
  if (node.type === "equationBlock") return [String(node.attrs?.["tex"])];
  if (words.some((each) => each !== undefined)) return [words.join("")];
  return inside.flatMap((each) => linesOf(each, nameOf));
}

// -- to name

/** A change that has no words to copy. */
export type NamedChange =
  | { is: "picture" | "file"; name: string }
  /** Null where it was removed. */
  | { is: "icon"; icon: string | null }
  | { is: "deletion" }
  /** Such as another kind of block, or a tick. */
  | { is: "other" };

/**
 * What was changed beside the words of `wordsToCopy`, so that the person knows what is
 * lost. A deletion, or another look, is named only where it is all there was.
 */
export function changesToName(unsent: Unsent): NamedChange[] {
  const { title, icon, text } = unsent;
  const named: NamedChange[] = icon === undefined ? [] : [{ is: "icon", icon }];
  let rest: NamedChange[] = title?.trim() === "" ? [{ is: "deletion" }] : [];
  try {
    const [before, after] = text ? [readPage(text.before), readPage(text.after)] : [];
    if (before && after && !before.eq(after)) {
      const were = new Set(attachmentsIn(before).map(({ id }) => id));
      for (const { type, id, name } of attachmentsIn(after)) {
        if (!were.has(id)) named.push({ is: type, name });
      }
      const { doc, marks } = markedChanges(before, after);
      const went = marks.some(({ kind }) => kind === "removed");
      const came = marks.filter(({ kind }) => kind === "added");
      // An empty line is nothing to miss.
      if (went || came.some(({ from, to }) => said(doc, from, to).trim() !== "")) {
        rest = [{ is: came.length > 0 ? "other" : "deletion" }];
      }
    }
  } catch {
    // Another build's.
    rest = [{ is: "other" }];
  }
  return named.length > 0 || wordsToCopy(unsent, () => "Page") !== "" ? named : rest;
}

function attachmentsIn(doc: Node): (FileAttrs & { type: "picture" | "file" })[] {
  const found: (FileAttrs & { type: "picture" | "file" })[] = [];
  doc.descendants((node) => {
    const attrs = attachmentOf(node);
    if (attrs) found.push({ ...attrs, type: node.type.name as "picture" | "file" });
  });
  return found;
}
