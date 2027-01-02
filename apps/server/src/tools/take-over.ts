// Claude's Take over: does for the person what worked on the copy (try-out.ts), with the
// same input, so that an agent needn't write it out again. Each step goes through the tool
// it is a call of, so it is refused and undone as any other call is.

import { counted, type Page, type ToolPage } from "@loom/contract";
import { callTool, loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import type { Pages } from "../pages/pages.ts";
import { NoTrialError, type Trial, type TrialStep } from "../trials/trials.ts";
import { copyIsGone, type TryOutOptions } from "./try-out.ts";

/** Why a step is nothing to take over; those of the other tools are. */
const nothingToTake: Readonly<Record<string, string>> = {
  find: "only looks",
  read: "only reads",
  press: "presses a Button, which only the person does with theirs",
  to_day: "lets days go by, which only a copy can",
};

export interface TakeOverOptions extends TryOutOptions {
  /** The tools as they work on the person's Pages. */
  all: readonly AgentTool[];
  pages: Pick<Pages, "find" | "list">;
}

export function takeOverTool({ onCopy, all, pages }: TakeOverOptions): AgentTool {
  return loomTool("take_over", {
    description:
      "Does for the person what you did on the copy of try_out, with the same input, so that you needn't write it out again. Name the steps by the numbers they have in its answers, and leave out those that only tested, such as rows with made-up values. What a step makes gets an address of its own, and the steps after it go by that. When a step is refused, those before it are done and stay: see to what it says and take over the rest, or do that with its tool. The person sees each change, and can take it back, as always. It works while the copy is there, ten minutes after you last used it.",
    readOnly: false,
    run: async ({ steps: numbers }) => {
      try {
        return await onCopy(true, async (trial) => {
          const steps = chosen(trial, numbers);
          refuseLoose(steps, trial, pages);
          await readAgain(trial, { upTo: steps.at(-1)!.number, all, pages });
          const said: string[] = [];
          const changed: ToolPage[] = [];
          for (const [index, { number, step }] of steps.entries()) {
            const about = `Step ${number}, ${step.tool}`;
            const tool = all.find(({ name }) => name === step.tool)!;
            const answer = await callTool(tool, asTaken(step.input, trial));
            if (answer.isError) {
              const after = steps.length - index - 1;
              said.push(
                `${about}, was refused${after > 0 ? `, and ${counted(after, "step")} after it not done` : ""}:\n${answer.text}`,
              );
              // With nothing done, the whole call is refused.
              if (index === 0) throw new ToolRefusal(said.join("\n\n"));
              break;
            }
            step.isTaken = true;
            const own = answer.pages ?? [];
            for (const [nth, id] of step.made.entries()) {
              if (own[nth]) trial.taken.set(id, own[nth].id);
            }
            changed.push(...own);
            said.push(`${about}:\n${answer.text}`);
          }
          const done = new Set(changed.map(({ id }) => id));
          for (const page of pages.list()) if (done.has(page.id)) trial.asOf?.set(...stampOf(page));
          return {
            text: ["This was done in the person's own Pages.", ...said].join("\n\n"),
            pages: changed,
          };
        });
      } catch (error) {
        if (!(error instanceof NoTrialError)) throw error;
        throw new ToolRefusal(`${copyIsGone} Do it with the tools themselves.`);
      }
    },
  });
}

interface Chosen {
  number: number;
  step: TrialStep;
}

/** The steps with these numbers, in the order they were done in. */
function chosen({ steps }: Trial, numbers: readonly number[]): Chosen[] {
  return [...new Set(numbers)]
    .toSorted((a, b) => a - b)
    .map((number) => {
      const step = steps[number - 1];
      if (!step) {
        throw new ToolRefusal(
          `There is no step ${number}: ${counted(steps.length, "step")} ${steps.length === 1 ? "was" : "were"} done on the copy.`,
        );
      }
      const why = nothingToTake[step.tool];
      if (why) throw new ToolRefusal(`Step ${number} ${why}: leave it out.`);
      if (step.isTaken) throw new ToolRefusal(`Step ${number} was taken over already.`);
      return { number, step };
    });
}

const anyId = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

/** Refuses a step about a Page that is there on the copy alone. */
function refuseLoose(
  steps: readonly Chosen[],
  trial: Trial,
  pages: TakeOverOptions["pages"],
): void {
  const there = new Set(trial.taken.keys());
  for (const { number, step } of steps) {
    for (const [id] of JSON.stringify(step.input).matchAll(anyId)) {
      if (there.has(id) || pages.find(id)) continue;
      const maker = trial.steps.findIndex(({ made }) => made.includes(id)) + 1;
      if (maker > 0) {
        throw new ToolRefusal(
          `Step ${number} is about a Page that step ${maker} makes. Take over both, or neither.`,
        );
      }
      if (trial.has.pages.find(id)) {
        throw new ToolRefusal(
          `Step ${number} is about a Page that came by itself on the copy, and the person has none such. Do this one with its tool.`,
        );
      }
    }
    for (const id of step.made) there.add(id);
  }
}

/** With every Page by the address it has for the person. */
const asTaken = (input: unknown, { taken }: Trial): unknown =>
  JSON.parse(JSON.stringify(input).replaceAll(anyId, (id) => taken.get(id) ?? id));

const stampOf = ({ id, updatedAt }: Page): [string, number] => [id, updatedAt];
export const stampsOf = (pages: readonly Page[]): Map<string, number> =>
  new Map(pages.map(stampOf));

/**
 * What the agent read on the copy it knows of the person's Pages too, as long as these are
 * as they were copied. Once anything else was changed it doesn't, and a step is refused
 * with what has to be read.
 */
async function readAgain(
  { asOf, steps }: Trial,
  { upTo, all, pages }: Pick<TakeOverOptions, "all" | "pages"> & { upTo: number },
): Promise<void> {
  const now = pages.list();
  if (!asOf || now.length !== asOf.size) return;
  if (now.some(({ id, updatedAt }) => asOf.get(id) !== updatedAt)) return;
  for (const { tool: name, input } of steps.slice(0, upTo)) {
    if (name !== "read" && name !== "find") continue;
    const { look, attachment } = input as Record<string, unknown>;
    if (look || attachment) continue;
    await callTool(
      all.find((tool) => tool.name === name)!,
      input,
    );
  }
}
