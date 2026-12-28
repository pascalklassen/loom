import type { Session, TranscriptEntry, TranscriptEvent } from "@loom/contract";
import { expect, test } from "vitest";
import { applyEntry, foldTranscript } from "./transcript.ts";

const session: Session = {
  id: "00000000-0000-4000-8000-000000000001",
  projectId: "demo",
  kind: "chat",
  title: "Demo",
  agent: "fake",
  state: "working",
  permissionMode: "ask",
  toolSet: "everything",
  lastTurn: null,
  createdAt: 0,
  updatedAt: 0,
};

let seq = 0;
const entry = (event: TranscriptEvent): TranscriptEntry => ({ seq: ++seq, at: 0, event });

test("streamed text grows one row, and its final text settles it", () => {
  const state = foldTranscript(session, [
    entry({ type: "user-message", text: "hi" }),
    entry({ type: "turn-started" }),
    entry({ type: "text-delta", blockId: "m:0", kind: "text", text: "Hel" }),
  ]);
  expect(state.order).toHaveLength(2);
  const order = state.order;

  const effect = applyEntry(
    state,
    entry({ type: "text-delta", blockId: "m:0", kind: "text", text: "lo" }),
  );
  expect(effect).toEqual({ rowId: "m:0", added: false });
  // Growing a row leaves the order alone, so nothing that reads only the order wakes.
  expect(state.order).toBe(order);
  expect(state.rows.get("m:0")).toMatchObject({ text: "Hello", streaming: true });

  applyEntry(state, entry({ type: "text", blockId: "m:0", kind: "text", text: "Hello" }));
  expect(state.rows.get("m:0")).toMatchObject({ text: "Hello", streaming: false });
});

test("a tool call gathers its result; a Waiting point notes when it is withdrawn", () => {
  const state = foldTranscript(session, [
    entry({ type: "tool-call", toolCallId: "t1", name: "Write", input: { file_path: "a" } }),
    entry({
      type: "waiting",
      waitingPoint: {
        kind: "approval",
        id: "w1",
        toolCallId: "t1",
        toolName: "Write",
        title: "Write: a",
        input: {},
        options: [{ id: "allow", label: "Allow", intent: "allow_once" }],
      },
    }),
    entry({ type: "waiting-withdrawn", waitingId: "w1", reason: "turn-ended" }),
    entry({ type: "tool-result", toolCallId: "t1", isError: true, output: "Withdrawn." }),
  ]);
  expect(state.rows.get("t1")).toMatchObject({ result: { isError: true, output: "Withdrawn." } });
  expect(state.rows.get("waiting:w1")).toMatchObject({ withdrawn: "turn-ended" });
});

test("only turns that didn't succeed leave a row", () => {
  const state = foldTranscript(session, [
    entry({ type: "turn-ended", verdict: "success" }),
    entry({ type: "turn-ended", verdict: "cancelled" }),
    entry({ type: "turn-ended", verdict: "failure", error: "Boom" }),
    entry({ type: "agent-error", text: "Claude Code is too old." }),
  ]);
  expect([...state.rows.values()].map((row) => row.kind)).toEqual([
    "turn-end",
    "turn-end",
    "notice",
  ]);
});

test("a message's row names the images sent with it", () => {
  const state = foldTranscript(session, [
    entry({ type: "user-message", text: "Look", images: ["shot.png", "logo.png"] }),
  ]);
  expect(state.rows.get(state.order[0]!)).toMatchObject({
    kind: "user",
    text: "Look",
    images: ["shot.png", "logo.png"],
  });
});

/** A file tool's call and its result, as the server records them. */
function edit(id: string, path: string, result: { isError?: boolean; at?: number } | null) {
  const call: TranscriptEvent = {
    type: "tool-call",
    toolCallId: id,
    name: "Edit",
    input: { file_path: path },
    edits: [{ path, oldText: "a", newText: "b" }],
  };
  if (!result) return [entry(call)];
  const { isError = false, at } = result;
  const edits = at && [
    { path, oldText: "x\na\n", newText: "x\nb\n", startLine: { old: at, new: at } },
  ];
  return [
    entry(call),
    entry({
      type: "tool-result",
      toolCallId: id,
      isError,
      output: "",
      ...(edits ? { edits } : {}),
    }),
  ];
}

test("an edit's result brings its place in the file", () => {
  const state = foldTranscript(session, edit("e1", "a.ts", { at: 7 }));
  expect(state.rows.get("e1")).toMatchObject({
    edits: [{ oldText: "x\na\n", newText: "x\nb\n", startLine: { old: 7, new: 7 } }],
  });
});

test("a turn's edits are rows while it runs, and one summary by file once it ends", () => {
  const state = foldTranscript(session, [
    entry({ type: "user-message", text: "go" }),
    entry({ type: "turn-started" }),
    ...edit("e1", "a.ts", { at: 7 }),
    ...edit("e2", "b.ts", { at: 1 }),
    ...edit("e3", "a.ts", { at: 30 }),
  ]);
  expect(state.order.slice(1)).toEqual(["e1", "e2", "e3"]);

  const effect = applyEntry(state, entry({ type: "turn-ended", verdict: "success" }));
  expect(effect.added).toBe(true);
  expect(state.order).toHaveLength(2);
  const summary = state.rows.get(state.order[1]!);
  expect(summary).toMatchObject({
    kind: "changes",
    files: [
      { path: "a.ts", edits: [{ startLine: { old: 7 } }, { startLine: { old: 30 } }] },
      { path: "b.ts", edits: [{ startLine: { old: 1 } }] },
    ],
  });

  // The next turn has a summary of its own.
  for (const next of [
    entry({ type: "turn-started" }),
    ...edit("e4", "c.ts", { at: 2 }),
    entry({ type: "turn-ended", verdict: "failure", error: "Boom" }),
  ]) {
    applyEntry(state, next);
  }
  const kinds = state.order.map((id) => state.rows.get(id)!.kind);
  expect(kinds).toEqual(["user", "changes", "changes", "turn-end"]);
  expect(state.rows.get(state.order[2]!)).toMatchObject({ files: [{ path: "c.ts" }] });
});

test("an edit that failed or never finished stays a row of its own", () => {
  const state = foldTranscript(session, [
    entry({ type: "turn-started" }),
    ...edit("e1", "a.ts", { isError: true }),
    ...edit("e2", "b.ts", null),
  ]);
  const effect = applyEntry(state, entry({ type: "turn-ended", verdict: "cancelled" }));
  expect(effect).toMatchObject({ added: true, others: ["e2"] });
  expect(state.order.map((id) => state.rows.get(id)!.kind)).toEqual(["tool", "tool", "turn-end"]);
  expect(state.rows.get("e1")).toMatchObject({ result: { isError: true } });
  // Nothing runs any more.
  expect(state.rows.get("e2")).toMatchObject({ cutOff: true });
});

test("a turn that changed nothing leaves no summary", () => {
  const state = foldTranscript(session, [
    entry({ type: "turn-started" }),
    entry({ type: "text", blockId: "m:0", kind: "text", text: "Hello" }),
  ]);
  const order = state.order;
  applyEntry(state, entry({ type: "turn-ended", verdict: "success" }));
  expect(state.order).toBe(order);
});

test("a tool call that asks first says so until it is answered", () => {
  const state = foldTranscript(session, [
    entry({ type: "turn-started" }),
    entry({ type: "tool-call", toolCallId: "t1", name: "Bash", input: { command: "ls" } }),
  ]);
  const asked = applyEntry(
    state,
    entry({
      type: "waiting",
      waitingPoint: {
        kind: "approval",
        id: "w1",
        toolCallId: "t1",
        toolName: "Bash",
        title: "Bash: ls",
        input: { command: "ls" },
        options: [{ id: "allow", label: "Allow", intent: "allow_once" }],
      },
    }),
  );
  expect(asked).toMatchObject({ rowId: "waiting:w1", others: ["t1"] });
  expect(state.rows.get("t1")).toMatchObject({ asks: true });
  const answered = applyEntry(
    state,
    entry({
      type: "waiting-answered",
      waitingId: "w1",
      answer: { kind: "option", optionId: "allow" },
      by: "browser",
    }),
  );
  expect(answered).toMatchObject({ others: ["t1"] });
  expect(state.rows.get("t1")).not.toHaveProperty("asks");
});
