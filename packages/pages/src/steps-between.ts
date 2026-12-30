// The steps that make one document into another, as small as they can be, so that
// whoever types in it meanwhile keeps their place and their words.

import { Fragment, Slice, type Node } from "@tiptap/pm/model";
import { ReplaceStep, type Step } from "@tiptap/pm/transform";
import { align, gapsOf } from "./align.ts";
import { isSameSetUp, settingSteps } from "./set-up-steps.ts";
import { isAlike, wordsOf } from "./words.ts";

/** Empty when they are the same. Applied in order, they lead from `before` to `after`. */
export function stepsBetween(before: Node, after: Node): Step[] {
  // The last first, so the places of those before it stay as they are.
  const steps = changesIn(before, after, 0).toReversed();
  if (leads(before, steps, after)) return steps;
  const one = oneChange(before, after, 0);
  if (one && leads(before, [one], after)) return [one];
  return [new ReplaceStep(0, before.content.size, new Slice(after.content, 0, 0))];
}

/**
 * The step that adds blocks at the end, but before an empty last line: whoever is in that
 * may be typing in it, and would type in one of these if it took the line's place.
 */
export function stepAtEnd(doc: Node, added: readonly Node[]): Step {
  const last = doc.lastChild!;
  const isEmpty = last.isTextblock && last.content.size === 0;
  const at = doc.content.size - (isEmpty ? last.nodeSize : 0);
  return new ReplaceStep(at, at, new Slice(Fragment.from(added), 0, 0));
}

/**
 * What differs, by whole words and blocks, in the order it stands there: for whoever
 * follows a place through the changes, as the smallest steps may cut across two blocks.
 * Every place is one in `before`.
 */
export function differences(before: Node, after: Node): ReplaceStep[] {
  const steps = changesIn(before, after, 0, wholeChange) as ReplaceStep[];
  if (leads(before, steps.toReversed(), after)) return steps;
  return before.eq(after) ? [] : [wholeChange(before, after, 0)];
}

function leads(before: Node, steps: readonly Step[], after: Node): boolean {
  let doc: Node | null = before;
  for (const step of steps) doc = doc && step.apply(doc).doc;
  return doc?.eq(after) ?? false;
}

/**
 * What to change in a block's content, which starts at `at`, in the order it stands
 * there. Every place is one in the document before any of the changes.
 */
function changesIn(before: Node, after: Node, at: number, change: Change = oneChange): Step[] {
  const [old, next] = before.inlineContent
    ? [wordsOf(before), wordsOf(after)]
    : [[...before.children], [...after.children]];
  const equal = align(old, next, (one, other) => one.eq(other));
  const steps: Step[] = [];
  let [reached, from] = [0, at];
  for (const { a, b } of gapsOf(equal, [old.length, next.length])) {
    from += sizeOf(old.slice(reached, a[0]));
    const [went, came] = [old.slice(...a), next.slice(...b)];
    const whole = change(before.copy(Fragment.from(went)), after.copy(Fragment.from(came)), from);
    const apart = before.inlineContent ? null : changedApart(went, came, from, change);
    if (apart && removes(apart) < removes(whole ? [whole] : [])) steps.push(...apart);
    else if (whole) steps.push(whole);
    from += sizeOf(went);
    reached = a[1];
  }
  return steps;
}

/** The same for a run of blocks, each that is still there changed where it stands. */
function changedApart(
  went: readonly Node[],
  came: readonly Node[],
  at: number,
  change: Change,
): Step[] {
  /** The smallest steps change what is set up, such as a View, setting by setting. */
  const isSetUp = (node: Node, other: Node) => change === oneChange && isSameSetUp(node, other);
  const pairs =
    went.length === came.length
      ? went.flatMap((node, index): [number, number][] =>
          goesOnAs(node, came[index]!) || isSetUp(node, came[index]!) ? [[index, index]] : [],
        )
      : align(went, came, (node, other) => isAlike(node, other) || isSetUp(node, other));
  const steps: Step[] = [];
  let [gone, come, from] = [0, 0, at];
  for (const [i, j] of [...pairs, [went.length, came.length] as const]) {
    const size = sizeOf(went.slice(gone, i));
    if (size > 0 || j > come) {
      const content = Fragment.from(came.slice(come, j));
      steps.push(new ReplaceStep(from, from + size, new Slice(content, 0, 0)));
    }
    from += size;
    if (i < went.length) {
      const [node, other] = [went[i]!, came[j]!];
      const isOne = isSetUp(node, other);
      steps.push(
        ...(isOne ? settingSteps(node, other, from) : changesIn(node, other, from + 1, change)),
      );
      from += went[i]!.nodeSize;
    }
    [gone, come] = [i + 1, j + 1];
  }
  return steps;
}

/** Whether one block can become the other by changes inside it. */
const goesOnAs = (one: Node, other: Node): boolean =>
  one.sameMarkup(other) && !one.isLeaf && one.inlineContent === other.inlineContent;

/** One change of a block's content into another's, or into part of it. */
type Change = (before: Node, after: Node, at: number) => ReplaceStep | null;

const wholeChange = (before: Node, { content }: Node, at: number): ReplaceStep =>
  new ReplaceStep(at, at + before.content.size, new Slice(content, 0, 0));

/** One change over all that differs in two blocks' content; null when nothing does. */
function oneChange(before: Node, after: Node, at: number): ReplaceStep | null {
  const from = before.content.findDiffStart(after.content);
  if (from === null) return null;
  let { a: to, b: until } = before.content.findDiffEnd(after.content)!;
  // The end was looked for past the start: "aa" to "aaa" differs nowhere in particular.
  const over = from - Math.min(to, until);
  if (over > 0) [to, until] = [to + over, until + over];
  return new ReplaceStep(at + from, at + to, after.slice(from, until));
}

const sizeOf = (nodes: readonly Node[]): number =>
  nodes.reduce((size, { nodeSize }) => size + nodeSize, 0);

/** How much of what was there these take away. */
const removes = (steps: readonly Step[]): number =>
  steps.reduce((sum, step) => sum + (step instanceof ReplaceStep ? step.to - step.from : 0), 0);
