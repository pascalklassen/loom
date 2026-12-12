// Sample Chats for stories and tests: Sessions, and a Transcript that shows every kind
// of row, served by a transcript store that needs no server.

import type { Session, SessionSnapshot, TranscriptEntry, TranscriptEvent } from "@loom/contract";
import { createTranscriptStore, type TranscriptStore } from "./transcript-store.ts";

const base = {
  projectId: "loom",
  kind: "chat",
  agent: "claude",
  permissionMode: "ask",
  createdAt: 0,
  updatedAt: 0,
} as const;

export const sampleSessions: Session[] = [
  {
    ...base,
    id: "5a3c1f0e-8d2b-4c6a-9e71-2b4d6f8a0c11",
    title: "Tidy the README",
    state: "needs-you",
    lastTurn: null,
  },
  {
    ...base,
    id: "7b1e2d3c-4f5a-4b6c-8d9e-0f1a2b3c4d55",
    title: "Explain the live stream",
    state: "idle",
    lastTurn: { verdict: "success", at: 0 },
  },
  {
    ...base,
    id: "3d4e5f60-7182-4394-a5b6-c7d8e9f0a177",
    title: "Run the migration",
    state: "interrupted",
    lastTurn: { verdict: "interrupted", at: 0 },
  },
  {
    ...base,
    id: "2e4f6a8c-0b1d-4e3f-a5b7-c9d1e3f5a799",
    title: "Make the Chat view fit a phone",
    state: "working",
    lastTurn: null,
  },
  {
    ...base,
    id: "9c8d7e6f-5a4b-4c3d-8e2f-1a0b9c8d7e66",
    title: "Run the flaky test",
    state: "idle",
    lastTurn: { verdict: "failure", error: "Claude Code ended the turn early.", at: 0 },
  },
];

/** The Workspace the sample threads work in. */
export const sampleWorkspaceId = "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f";

/**
 * A Workspace's threads, newest first: one at work, and an older one, done.
 * The Session list holds them beside the Project's Chats.
 */
export const sampleThreads: Session[] = [
  {
    ...base,
    id: "4c6e8a0b-2d4f-4a6c-8e0a-2c4e6a8c0e22",
    workspaceId: sampleWorkspaceId,
    title: "Make the thread view fit a phone",
    state: "working",
    lastTurn: { verdict: "success", at: 0 },
    createdAt: 2,
  },
  {
    ...base,
    id: "1a3c5e7a-9b1d-4f3a-8c5e-7a9c1e3a5c33",
    workspaceId: sampleWorkspaceId,
    title: "Count the routes that render a thread",
    state: "idle",
    lastTurn: { verdict: "success", at: 0 },
    createdAt: 1,
  },
];

/** A Workspace's thread waiting on the person with a question: the Needs-you inbox lists it. */
export const sampleWaitingThread: Session = {
  ...base,
  id: "8e0a2c4e-6a8c-4e0a-9c2e-4a6c8e0a2c44",
  workspaceId: sampleWorkspaceId,
  title: "Pick the switcher's icons",
  state: "needs-you",
  lastTurn: null,
  createdAt: 3,
};

const events: TranscriptEvent[] = [
  { type: "user-message", text: "Tidy the README's opening and show me the change." },
  { type: "turn-started" },
  {
    type: "text",
    blockId: "m1:0",
    kind: "text",
    text: "I'll read it first. The opening uses `LoomServer` before saying what it is:\n\n```ts\nconst server = await startLoomServer({ port: 0 });\n```",
  },
  {
    type: "tool-call",
    toolCallId: "t1",
    name: "Read",
    input: { file_path: "README.md" },
  },
  { type: "tool-result", toolCallId: "t1", isError: false, output: "# Loom, reimagined\n…" },
  {
    type: "tool-call",
    toolCallId: "t2",
    name: "Edit",
    input: { file_path: "README.md", old_string: "", new_string: "" },
    edits: [
      {
        path: "README.md",
        oldText: "# Loom, reimagined\n\nLoom is a personal software factory.\n",
        newText:
          "# Loom, reimagined\n\nLoom is a personal software factory: it drives Claude Code for you.\n",
      },
    ],
  },
  {
    type: "waiting",
    waitingPoint: {
      kind: "approval",
      id: "w1",
      toolCallId: "t2",
      toolName: "Edit",
      title: "Edit: README.md",
      input: {},
      options: [
        { id: "allow", label: "Allow", intent: "allow_once" },
        { id: "allow-always", label: "Allow for this Session", intent: "allow_always" },
        { id: "deny", label: "Deny", intent: "reject_once" },
        { id: "deny-always", label: "Deny for this Session", intent: "reject_always" },
      ],
    },
  },
  {
    type: "waiting",
    waitingPoint: {
      kind: "question",
      id: "w2",
      questions: [
        {
          question: "Keep the badge row?",
          header: "Badges",
          multiSelect: false,
          options: [{ label: "Keep it" }, { label: "Drop it" }],
        },
      ],
    },
  },
  {
    type: "waiting-answered",
    waitingId: "w2",
    answer: { kind: "answers", answers: { "Keep the badge row?": "Keep it" } },
    by: "browser",
  },
  { type: "turn-ended", verdict: "cancelled" },
  { type: "agent-error", text: "Claude Code 2.1.300 is too old: Loom needs 2.1.326 or newer." },
  { type: "text-delta", blockId: "m2:0", kind: "text", text: "Still streaming: 1 2 3 4" },
];

export const sampleEntries: TranscriptEntry[] = events.map((event, index) => ({
  seq: index + 1,
  at: 0,
  event,
}));

/** What the interrupted sample Chat holds. */
const interruptedEntries: TranscriptEntry[] = [
  { type: "user-message", text: "Run the migration on a copy of the database." },
  { type: "turn-started" },
  { type: "text-delta", blockId: "m9:0", kind: "text", text: "Copying the database first, then" },
  { type: "turn-ended", verdict: "interrupted" },
].map((event, index) => ({ seq: index + 1, at: 0, event: event as TranscriptEvent }));

/** What the working sample thread holds: a turn under way, an edit done and a tool still running. */
const workingEntries: TranscriptEntry[] = (
  [
    {
      type: "user-message",
      text: "Make the thread view fit a phone.",
      images: ["phone-thread.png"],
    },
    { type: "turn-started" },
    {
      type: "text",
      blockId: "w1:0",
      kind: "text",
      text: "Counting the routes that render a thread first.",
    },
    {
      type: "tool-call",
      toolCallId: "w-t1",
      name: "Edit",
      // Claude Code names files by absolute path.
      input: { file_path: "D:\\loom-reimagined\\apps\\web\\src\\chats\\composer.tsx" },
      edits: [
        {
          path: "D:\\loom-reimagined\\apps\\web\\src\\chats\\composer.tsx",
          oldText: '<div className="px-6 pt-2 pb-4">\n',
          newText: '<div className="px-3 pt-2 pb-3">\n',
        },
      ],
    },
    { type: "tool-result", toolCallId: "w-t1", isError: false, output: "Edited." },
    {
      type: "tool-call",
      toolCallId: "w-t2",
      name: "Bash",
      input: { command: "pnpm exec vitest run src/chats" },
    },
    { type: "text-delta", blockId: "w2:0", kind: "text", text: "Running the Chat tests while" },
  ] satisfies TranscriptEvent[]
).map((event, index) => ({ seq: index + 1, at: 0, event }));

/** What the older sample thread holds: a turn that ended. */
const olderThreadEntries: TranscriptEntry[] = (
  [
    { type: "user-message", text: "Count the routes that render a thread." },
    { type: "turn-started" },
    {
      type: "text",
      blockId: "c1:0",
      kind: "text",
      text: "Three routes render a thread: a Project's, a Workspace's and the old Chat page.",
    },
    { type: "turn-ended", verdict: "success" },
  ] satisfies TranscriptEvent[]
).map((event, index) => ({ seq: index + 1, at: 0, event }));

/** What the waiting sample thread holds: a question still open. */
const waitingThreadEntries: TranscriptEntry[] = (
  [
    { type: "user-message", text: "Give the phone's panel switcher icons." },
    { type: "turn-started" },
    {
      type: "waiting",
      waitingPoint: {
        kind: "question",
        id: "q1",
        questions: [
          {
            question: "Which icon set should the switcher use?",
            header: "Icons",
            multiSelect: false,
            options: [{ label: "Lucide outlines" }, { label: "Filled glyphs" }],
          },
        ],
      },
    },
  ] satisfies TranscriptEvent[]
).map((event, index) => ({ seq: index + 1, at: 0, event }));

const entriesBySession = new Map([
  ["5a3c1f0e-8d2b-4c6a-9e71-2b4d6f8a0c11", () => sampleEntries],
  ["3d4e5f60-7182-4394-a5b6-c7d8e9f0a177", () => interruptedEntries],
  ["2e4f6a8c-0b1d-4e3f-a5b7-c9d1e3f5a799", () => workingEntries],
  ["4c6e8a0b-2d4f-4a6c-8e0a-2c4e6a8c0e22", () => workingEntries],
  ["1a3c5e7a-9b1d-4f3a-8c5e-7a9c1e3a5c33", () => olderThreadEntries],
  ["8e0a2c4e-6a8c-4e0a-9c2e-4a6c8e0a2c44", () => waitingThreadEntries],
]);

/** A transcript store that serves the sample Sessions and threads, with their Transcripts. */
export function sampleTranscripts(): TranscriptStore {
  return createTranscriptStore(async function* (sessionId) {
    const session = [...sampleSessions, ...sampleThreads, sampleWaitingThread].find(
      (candidate) => candidate.id === sessionId,
    );
    if (!session) return;
    const data: SessionSnapshot = {
      session,
      entries: entriesBySession.get(session.id)?.() ?? [],
    };
    yield { type: "snapshot", stream: "sample", seq: 0, data };
    // Live, with nothing more to say.
    await new Promise(() => {});
  });
}
