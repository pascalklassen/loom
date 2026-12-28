// The steps that make one document into another, as small as they can be, so that
// whoever types in it meanwhile keeps their place and their words.

import { Fragment, Slice, type Node } from "@tiptap/pm/model";
import { ReplaceStep, type Step } from "@tiptap/pm/transform";
import { align, gapsOf } from "./align.ts";

/** Empty when they are the same. Applied in order, they lead from `before` to `after`. */
export function stepsBetween(before: Node, after: Node): Step[] {
  const [old, next] = [[...before.children], [...after.children]];
  const gaps = gapsOf(
    align(old, next, (one, other) => one.eq(other)),
    [old.length, next.length],
  ).flatMap(({ a, b }) => {
    // As many as before: each is changed where it stands.
    if (a[1] - a[0] !== b[1] - b[0]) return [{ a, b }];
    return old.slice(...a).map((_block, at) => ({ a: one(a[0] + at), b: one(b[0] + at) }));
  });
  const steps: Step[] = [];
  let doc = before;
  // The last first, so the places of those before it stay as they are.
  for (const { a, b } of gaps.toReversed()) {
    const blocks = [...doc.children];
    const target = doc.copy(
      Fragment.from([...blocks.slice(0, a[0]), ...next.slice(...b), ...blocks.slice(a[1])]),
    );
    const step = oneStep(doc, target);
    if (step) steps.push(step);
    doc = target;
  }
  return steps;
}

const one = (at: number): [number, number] => [at, at + 1];

/** One step over all that differs; null when nothing does. */
function oneStep(before: Node, after: Node): Step | null {
  const from = before.content.findDiffStart(after.content);
  if (from === null) return null;
  let { a: to, b: until } = before.content.findDiffEnd(after.content)!;
  // The end was looked for past the start: "aa" to "aaa" differs nowhere in particular.
  const over = from - Math.min(to, until);
  if (over > 0) [to, until] = [to + over, until + over];
  const step = new ReplaceStep(from, to, after.slice(from, until));
  if (step.apply(before).doc?.eq(after)) return step;
  return new ReplaceStep(0, before.content.size, new Slice(after.content, 0, 0));
}
