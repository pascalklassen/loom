// Takes in steps the server ordered before those of this copy, which are moved on top.

import type { EditorState, Transaction } from "@tiptap/pm/state";
import { ReplaceStep, type Step } from "@tiptap/pm/transform";
import { receiveTransaction, sendableSteps } from "prosemirror-collab";

/** Whether it ends the line it is in, as Enter does. */
const breaksLine = (step: Step): boolean => step instanceof ReplaceStep && step.slice.openStart > 0;

/**
 * As `receiveTransaction`. Where both wrote at the same place, what is here goes after what
 * was there first, but for words at the end of a line that someone went on below
 * meanwhile: they would get into the next line.
 */
export function receive(
  state: EditorState,
  steps: readonly Step[],
  clients: readonly string[],
  options?: Parameters<typeof receiveTransaction>[3],
): Transaction {
  const ours = sendableSteps(state)?.steps ?? [];
  const staysBefore = steps.some(breaksLine) && !ours.some(breaksLine);
  const usual = ReplaceStep.MAP_BIAS;
  ReplaceStep.MAP_BIAS = staysBefore ? -1 : 1;
  try {
    return receiveTransaction(state, steps, clients, options);
  } finally {
    ReplaceStep.MAP_BIAS = usual;
  }
}
