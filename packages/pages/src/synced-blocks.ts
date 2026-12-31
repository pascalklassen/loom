// Synced blocks: the same blocks standing in several Pages, or several times in one
// (docs/adr/0022-a-synced-block-stands-in-full-in-every-page.md). Each place holds them in
// full, under one id. Here is what a change to a text does to them: which of them it
// changed, and what the text has to say so that all with one id say the same.

import { Fragment, type Node } from "@tiptap/pm/model";
import type { Step } from "@tiptap/pm/transform";
import { syncedIdOf } from "./section-blocks.ts";
import { stepsBeside } from "./unsent.ts";

/** What each synced block of a text holds, by its id, as often as it stands there. */
export function syncedIn(doc: Node): Map<string, Fragment[]> {
  const found = new Map<string, Fragment[]>();
  doc.descendants((node) => {
    const id = syncedIdOf(node);
    if (id !== null) found.set(id, [...(found.get(id) ?? []), node.content]);
    return !node.isTextblock;
  });
  return found;
}

export interface Evened {
  /** The text with each of its synced blocks saying the same wherever it stands, and none in another. */
  text: Node;
  /** What was written in, and so has to be said by the others with that id. */
  written: Map<string, Fragment>;
}

/**
 * What a change does to the synced blocks of a text. `steps` led from `before` to `after`;
 * `before` is null for a new text. `elsewhere` says what one holds in the other Pages, or null
 * where it stands in none.
 */
export function evened(
  { before, steps, after }: { before: Node | null; steps: readonly Step[]; after: Node },
  elsewhere: (id: string) => Fragment | null = () => null,
): Evened {
  const flat = withoutInner(after);
  const now = syncedIn(flat);
  const written = new Map<string, Fragment>();
  if (now.size === 0) return { text: flat, written };
  const was = before ? syncedIn(before) : new Map<string, Fragment[]>();
  const says = new Map<string, Fragment>();
  for (const [id, places] of now) {
    const known = was.get(id);
    const base = known?.[0] ?? firstSaid(id, before, steps) ?? places[0]!;
    // One more that says something else is an old copy that was put in, not one written in.
    const isAnother = places.length > (known?.length ?? 1);
    const isStill = isAnother && places.some((each) => each.eq(base));
    const wrote = isStill ? undefined : places.find((each) => !each.eq(base));
    const there = known ? null : elsewhere(id);
    if (wrote) written.set(id, there ? onto(there, base, wrote, flat) : wrote);
    says.set(id, written.get(id) ?? there ?? base);
  }
  return { text: withSynced(flat, says), written };
}

/** The text with these synced blocks saying this. */
export function withSynced(doc: Node, says: ReadonlyMap<string, Fragment>): Node {
  return mapped(doc, (node) => {
    const content = says.get(syncedIdOf(node) ?? "");
    return content && !content.eq(node.content) ? node.copy(content) : node;
  });
}

/** One can't be in another: it could be in itself. What is in it stays, as blocks of the outer one. */
const withoutInner = (doc: Node): Node =>
  mapped(doc, (node) => (syncedIdOf(node) === null ? node : node.copy(opened(node.content))));

const opened = (blocks: Fragment): Fragment =>
  mapChildren(blocks, (node) => {
    if (node.isTextblock || node.isLeaf) return [node];
    const inside = opened(node.content);
    if (syncedIdOf(node) !== null) return [...inside.content];
    return [inside === node.content ? node : node.copy(inside)];
  });

/** The text with each synced block as `change` has it; what doesn't change is the same node. */
function mapped(node: Node, change: (synced: Node) => Node): Node {
  if (node.isTextblock || node.isLeaf) return node;
  if (syncedIdOf(node) !== null) return change(node);
  const inside = mapChildren(node.content, (child) => [mapped(child, change)]);
  return inside === node.content ? node : node.copy(inside);
}

function mapChildren(content: Fragment, change: (node: Node) => readonly Node[]): Fragment {
  const all = content.content.flatMap((node) => change(node));
  const isSame =
    all.length === content.childCount && all.every((node, at) => node === content.child(at));
  return isSame ? content : Fragment.from(all);
}

/** What one said as it came into the text, before it was written in. */
function firstSaid(id: string, before: Node | null, steps: readonly Step[]): Fragment | undefined {
  let doc = before;
  for (const step of steps) {
    doc = doc && step.apply(doc).doc;
    const [first] = (doc && syncedIn(withoutInner(doc)).get(id)) ?? [];
    if (first) return first;
  }
  return undefined;
}

/** What it says elsewhere, with what was written in this one put beside that. */
function onto(there: Fragment, base: Fragment, wrote: Fragment, { type }: Node): Fragment {
  const [now, before, after] = [there, base, wrote].map((content) => type.create(null, content));
  let doc = now!;
  for (const step of stepsBeside(doc, before!, after!)) doc = step.apply(doc).doc!;
  return doc.content;
}
