import type { Session, TranscriptEvent } from "@loom/contract";
import { expect, test } from "vitest";
import { blocksOf, currentStep, gistOf, sayStretch, stepsIn } from "./steps.ts";
import { foldTranscript } from "./transcript.ts";

const session = { id: "s1" } as Session;
const say = (blockId: string, kind: "text" | "thinking", text: string): TranscriptEvent => ({
  type: "text",
  blockId,
  kind,
  text,
});
const call = (id: string, name: string, input: Record<string, unknown> = {}): TranscriptEvent => ({
  type: "tool-call",
  toolCallId: id,
  name,
  input,
});
const done = (id: string, isError = false): TranscriptEvent => ({
  type: "tool-result",
  toolCallId: id,
  isError,
  output: "",
});
const used = (id: string, name: string, input?: Record<string, unknown>) => [
  call(id, name, input),
  done(id),
];

function drawn(events: TranscriptEvent[]) {
  const { order, rows } = foldTranscript(
    session,
    events.map((event, index) => ({ seq: index + 1, at: 0, event })),
  );
  const blocks = blocksOf(order, (id) => rows.get(id));
  return { blocks, rowsOf: (at: number) => blocks[at]!.rows.map((id) => rows.get(id)!) };
}

test("the steps between two messages are one block", () => {
  const { blocks } = drawn([
    { type: "user-message", text: "Go" },
    say("t1", "thinking", "Hm"),
    ...used("a", "Read", { file_path: "a.ts" }),
    say("m1", "text", "Found it."),
    ...used("b", "Bash", { command: "ls" }),
  ]);
  expect(blocks.map(({ rows }) => rows)).toEqual([["user:1"], ["t1", "a"], ["m1"], ["b"]]);
});

test("a question and a plan stand by themselves", () => {
  const { blocks } = drawn([
    ...used("a", "Read"),
    ...used("q", "AskUserQuestion"),
    ...used("b", "Read"),
    ...used("p", "ExitPlanMode", { plan: "# Plan" }),
  ]);
  expect(blocks.map(({ rows, steps }) => [...rows, steps])).toEqual([
    ["a", true],
    ["q", false],
    ["b", true],
    ["p", false],
  ]);
});

test("a stretch keeps its id when the turn's end takes its first step away", () => {
  const edits = [{ path: "a.ts", oldText: "a", newText: "b" }];
  const before: TranscriptEvent[] = [
    { type: "user-message", text: "Go" },
    { type: "turn-started" },
    { type: "tool-call", toolCallId: "e", name: "Edit", input: {}, edits },
    done("e"),
    ...used("a", "Bash", { command: "ls" }),
  ];
  const during = drawn(before).blocks[1]!;
  const after = drawn([...before, { type: "turn-ended", verdict: "success" }]).blocks[1]!;
  expect(during.rows).toEqual(["e", "a"]);
  expect(after.rows).toEqual(["a"]);
  expect(after.id).toBe(during.id);
});

test("a stretch says what is done, a file read twice once, and what failed", () => {
  const { rowsOf } = drawn([
    ...used("a", "Read", { file_path: "a.ts" }),
    ...used("b", "Read", { file_path: "a.ts" }),
    ...used("c", "Task"),
    { ...call("c1", "Bash"), parentToolCallId: "c" } as TranscriptEvent,
    done("c1", true),
    call("d", "Bash", { command: "ls" }),
    done("d", true),
    ...used("e", "mcp__garden__water"),
    call("f", "Bash", { command: "sleep 9" }),
  ]);
  expect(sayStretch(rowsOf(0))).toEqual({
    did: "Read 1 file, asked 1 other agent, ran 1 command and used 1 other tool",
    failed: 1,
    cutOff: 0,
  });
});

test("a stretch without a call that is done says what else there was", () => {
  const thought = drawn([say("t1", "thinking", "Hm"), say("t2", "thinking", "So")]);
  expect(sayStretch(thought.rowsOf(0)).did).toBe("Thought");
  const cut = drawn([
    { type: "turn-started" },
    call("a", "Bash"),
    call("b", "Bash"),
    { type: "turn-ended", verdict: "interrupted" },
  ]);
  expect(sayStretch(cut.rowsOf(0))).toEqual({ did: "Worked", failed: 0, cutOff: 2 });
});

test("Claude is at the step that waits, else at the one that runs, else at the last", () => {
  const events = [call("a", "Bash"), call("b", "Bash"), call("c", "Read")];
  const at = (more: TranscriptEvent[]) =>
    currentStep(stepsIn(drawn([...events, ...more]).rowsOf(0)))?.id;
  expect(at([done("c")])).toBe("b");
  expect(at([done("a"), done("b"), done("c")])).toBe("c");
  expect(
    at([
      {
        type: "waiting",
        waitingPoint: {
          kind: "approval",
          id: "w",
          toolCallId: "a",
          toolName: "Bash",
          title: "Bash",
          input: {},
          options: [],
        },
      },
    ]),
  ).toBe("a");
});

test("a thought goes by its first line, without its marks", () => {
  const row = { kind: "text", id: "t", thinking: true, streaming: false } as const;
  expect(gistOf({ ...row, text: "**Finding the cause**\n\nIt is late." })).toBe(
    "Finding the cause",
  );
  expect(gistOf({ ...row, text: "" })).toBe("");
});
