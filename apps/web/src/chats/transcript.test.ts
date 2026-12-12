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
