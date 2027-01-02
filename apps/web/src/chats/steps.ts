// The steps Claude takes between two messages: its tool calls, its thinking, and the
// approvals of them. However many there are, a stretch of them is one block of the
// Transcript, which says in a line what they came to.

import { loomToolOf, plainText, type LoomToolName } from "@loom/contract";
import { listed, t } from "@loom/language";
import type { TranscriptRow } from "./transcript.ts";

export type ToolRow = Extract<TranscriptRow, { kind: "tool" }>;
export type ThoughtRow = Extract<TranscriptRow, { kind: "text" }>;
type StepRow = ToolRow | ThoughtRow;

/** What the Transcript draws at a place: a row by itself, or a stretch of steps. */
export interface Block {
  id: string;
  rows: readonly string[];
  steps: boolean;
}

/** The person has a part in these, so they stand by themselves: a question, and a plan. */
const forThePerson = new Set(["AskUserQuestion", "ExitPlanMode"]);

/** Never changes for a row, so the blocks change only when the order does. */
function isStep(row: TranscriptRow | undefined): boolean {
  switch (row?.kind) {
    case "tool":
      return !forThePerson.has(row.name);
    case "text":
      return row.thinking;
    case "waiting":
      return (
        row.point.kind === "approval" &&
        row.point.toolCallId !== undefined &&
        !forThePerson.has(row.point.toolName)
      );
    default:
      return false;
  }
}

/** The rows as blocks. A stretch goes by the row before it, since its own first may be an edit, which goes when the turn ends. */
export function blocksOf(
  order: readonly string[],
  rowOf: (id: string) => TranscriptRow | undefined,
): Block[] {
  const blocks: Block[] = [];
  let stretch: string[] | null = null;
  for (const [index, id] of order.entries()) {
    if (!isStep(rowOf(id))) {
      stretch = null;
      blocks.push({ id, rows: [id], steps: false });
    } else if (stretch) stretch.push(id);
    else {
      stretch = [id];
      blocks.push({ id: `steps:${order[index - 1] ?? ""}`, rows: stretch, steps: true });
    }
  }
  return blocks;
}

/** The steps among a stretch's rows, without the approvals. */
export const stepsIn = (rows: readonly TranscriptRow[]): StepRow[] =>
  rows.filter((row): row is StepRow => row.kind === "tool" || row.kind === "text");

/** The step Claude is at: one that waits for the person, else one that runs, else the last. */
export function currentStep(steps: readonly StepRow[]): StepRow | undefined {
  const open = steps.filter((row) => row.kind === "tool" && !row.result);
  return (
    open.findLast((row) => row.kind === "tool" && row.asks) ??
    open.findLast((row) => row.kind === "tool" && !row.cutOff) ??
    steps.at(-1)
  );
}

/** The first words of a thought, to know it by. */
export function gistOf({ text }: ThoughtRow): string {
  // Only its start is looked at: a line has no room for more, and a long one grows by the word.
  return plainText(text.slice(0, 400)).trim().split("\n")[0]!;
}

type Counted =
  | "read"
  | "edited"
  | "ran"
  | "searched"
  | "opened"
  | "helped"
  | "searchedPages"
  | "readPages"
  | "lookedAt"
  | "changedPages"
  | "triedOut"
  | "used";

const agentTools: Record<string, Counted> = {
  Bash: "ran",
  PowerShell: "ran",
  Read: "read",
  Grep: "searched",
  Glob: "searched",
  WebSearch: "searched",
  WebFetch: "opened",
  Agent: "helped",
  Task: "helped",
};

const loomTools: Record<LoomToolName, Counted> = {
  find: "searchedPages",
  find_photos: "searched",
  read: "readPages",
  create: "changedPages",
  edit: "changedPages",
  move: "changedPages",
  delete: "changedPages",
  restore: "changedPages",
  change_database: "changedPages",
  import_csv: "changedPages",
  try_out: "triedOut",
  take_over: "changedPages",
};

/** What a call counts as, and the thing it counts: the same file read twice is one file. */
function countedAs({ id, name, input, edits }: ToolRow): { as: Counted; thing: string } {
  const loomTool = loomToolOf(name);
  if (loomTool === "read") {
    return typeof input.attachment === "string"
      ? { as: "lookedAt", thing: input.attachment }
      : { as: "readPages", thing: String(input.page) };
  }
  // Without its columns it only looks at the file.
  if (loomTool === "import_csv" && input.columns === undefined) {
    return { as: "lookedAt", thing: String(input.file) };
  }
  // The Trash, the chats and the Workspaces are no Pages to search.
  if (loomTool === "find" && input.list !== undefined) return { as: "searched", thing: id };
  if (loomTool) return { as: loomTools[loomTool], thing: id };
  if (edits?.length) return { as: "edited", thing: edits[0]!.path };
  const as = agentTools[name] ?? "used";
  return { as, thing: as === "read" ? String(input.file_path) : id };
}

export interface StretchSaid {
  /** "Read 3 files, searched twice and ran 1 command" */
  did: string;
  failed: number;
  cutOff: number;
}

/**
 * What a stretch came to. Only what is done counts, and what another agent does counts as
 * its own: "asked 1 agent".
 */
export function sayStretch(rows: readonly TranscriptRow[]): StretchSaid {
  const things = new Map<Counted, Set<string>>();
  let failed = 0;
  let cutOff = 0;
  for (const row of rows) {
    if (row.kind !== "tool" || row.parentId) continue;
    if (!row.result) {
      // One still asked for is no more cut off than its own line says.
      if (row.cutOff && !row.asks) cutOff += 1;
      continue;
    }
    if (row.result.isError) failed += 1;
    const { as, thing } = countedAs(row);
    things.set(as, (things.get(as) ?? new Set()).add(thing));
  }
  const did = listed([...things].map(([as, { size }]) => t(`chats.steps.${as}`, { count: size })));
  return {
    did: did ? did[0]!.toLocaleUpperCase() + did.slice(1) : sayWithoutCalls(rows),
    failed,
    cutOff,
  };
}

/** No call is done, or none is left: a turn's end takes its edits to the summary. */
function sayWithoutCalls(rows: readonly TranscriptRow[]): string {
  if (rows.some((row) => row.kind === "text")) return t("chats.steps.thought");
  const asked = rows.filter((row) => row.kind === "waiting").length;
  return asked > 0 ? t("chats.steps.askedYou", { count: asked }) : t("chats.steps.worked");
}
