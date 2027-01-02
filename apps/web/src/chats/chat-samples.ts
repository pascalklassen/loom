// Sample Chats for stories and tests: Sessions, and a Transcript that shows every kind
// of row, served by a transcript store that needs no server.

import type {
  LoomToolName,
  Page,
  RowValues,
  Session,
  SessionDelta,
  SessionSnapshot,
  ToolPage,
  ToolPageChange,
  TranscriptEntry,
  TranscriptEvent,
} from "@loom/contract";
import { attachmentUrl, loomToolId, resultsAtOnce } from "@loom/contract";
import { valueInWords } from "@loom/databases";
import { pageFormat } from "@loom/pages";
import { file, picture, sampleId, sent } from "../attachments/attachment-samples.ts";
import {
  databasePage,
  eachType,
  idOf,
  jobs,
  sixtyRows,
  tenRows,
} from "../databases/database-samples.ts";
import {
  checklist,
  heading,
  line as paragraph,
  lineWith,
  linkTo,
  pageIds,
  samplePage,
  website,
} from "../pages/page-samples.ts";
import { createTranscriptStore, type TranscriptStore } from "./transcript-store.ts";

const base = {
  projectId: "loom",
  kind: "chat",
  agent: "claude",
  permissionMode: "ask",
  toolSet: "everything",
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

/** The Workspace the sample chats work in. */
export const sampleWorkspaceId = "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f";

/**
 * A Workspace's chats, newest first: one at work, and an older one, done.
 * The Session list holds them beside the Project's Chats.
 */
export const sampleWorkspaceChats: Session[] = [
  {
    ...base,
    id: "4c6e8a0b-2d4f-4a6c-8e0a-2c4e6a8c0e22",
    workspaceId: sampleWorkspaceId,
    title: "Make the chat view fit a phone",
    state: "working",
    lastTurn: { verdict: "success", at: 0 },
    createdAt: 2,
  },
  {
    ...base,
    id: "1a3c5e7a-9b1d-4f3a-8c5e-7a9c1e3a5c33",
    workspaceId: sampleWorkspaceId,
    title: "Count the routes that render a chat",
    state: "idle",
    lastTurn: { verdict: "success", at: 0 },
    createdAt: 1,
  },
];

/** A Workspace's chat waiting on the person with a question: the Inbox lists it. */
export const sampleWaitingChat: Session = {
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

/** What the working sample chat holds: a turn under way, an edit done and a tool still running. */
const workingEntries: TranscriptEntry[] = (
  [
    {
      type: "user-message",
      text: "Make the chat view fit a phone.",
      images: ["phone-chat.png"],
    },
    { type: "turn-started" },
    {
      type: "text",
      blockId: "w1:0",
      kind: "text",
      text: "Counting the routes that render a chat first.",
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

/** What the older sample chat holds: a turn that ended. */
const olderChatEntries: TranscriptEntry[] = (
  [
    { type: "user-message", text: "Count the routes that render a chat." },
    { type: "turn-started" },
    {
      type: "text",
      blockId: "c1:0",
      kind: "text",
      text: "Three routes render a chat: a Project's, a Workspace's and the old Chat page.",
    },
    { type: "turn-ended", verdict: "success" },
  ] satisfies TranscriptEvent[]
).map((event, index) => ({ seq: index + 1, at: 0, event }));

/** What the waiting sample chat holds: a question still open. */
const waitingChatEntries: TranscriptEntry[] = (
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

const entriesOf = (happened: TranscriptEvent[], at = 0): TranscriptEntry[] =>
  happened.map((event, index) => ({ seq: index + 1, at, event }));

const checkout = "D:\\loom-reimagined\\";

/** An edit done: its call, and its result with the change's place in the file. */
function edited(
  id: string,
  path: string,
  line: number,
  oldText: string,
  newText: string,
): TranscriptEvent[] {
  const file_path = checkout + path.replaceAll("/", "\\");
  const edit = { path: file_path, oldText, newText };
  return [
    { type: "tool-call", toolCallId: id, name: "Edit", input: { file_path }, edits: [edit] },
    {
      type: "tool-result",
      toolCallId: id,
      isError: false,
      output: `The file ${file_path} has been updated.`,
      edits: [{ ...edit, startLine: { old: line, new: line } }],
    },
  ];
}

const retryEdits = [
  ...edited(
    "s-e1",
    "apps/server/src/fetch.ts",
    41,
    `export async function load(url: URL) {
  const response = await fetch(url);
  if (!response.ok) throw new HttpError(response.status);
  return response.json();
}
`,
    `export async function load(url: URL, { tries = 3 } = {}) {
  const response = await fetch(url);
  if (response.status >= 500 && tries > 1) {
    await pause(500);
    return load(url, { tries: tries - 1 });
  }
  if (!response.ok) throw new HttpError(response.status);
  return response.json();
}
`,
  ),
  ...edited(
    "s-e2",
    "apps/server/src/fetch.test.ts",
    12,
    `test("a failed request throws", async () => {
`,
    `test("a server error is tried three times", async () => {
  await expect(load(broken)).rejects.toThrow(HttpError);
  expect(broken.requests).toBe(3);
});

test("a failed request throws", async () => {
`,
  ),
];

const smallEdits = [
  "apps/web/src/chats/composer.tsx",
  "apps/web/src/chats/thread-view.tsx",
  "apps/web/src/shell/top-bar.tsx",
  "packages/contract/src/session.ts",
  "docs/STYLEGUIDE.md",
].flatMap((path, index) =>
  edited(`s-m${index}`, path, 8 + index * 20, "  tries: 1,\n", "  tries: 3,\n  pause: 500,\n"),
);

const asked = (text: string, turn?: string): TranscriptEvent[] => [
  { type: "user-message", text },
  { type: "turn-started", ...(turn ? { turn } : {}) },
];
const said = (blockId: string, text: string): TranscriptEvent => ({
  type: "text",
  blockId,
  kind: "text",
  text,
});
const ran = (id: string, command: string, output: string, isError = false): TranscriptEvent[] => [
  { type: "tool-call", toolCallId: id, name: "Bash", input: { command } },
  { type: "tool-result", toolCallId: id, isError, output },
];

/** A call of a tool of Loom's own, with the Pages it found or read. */
const usedLoom = (
  id: string,
  tool: LoomToolName,
  input: Record<string, unknown>,
  pages: ToolPage[],
  /** What a search found in all, where it isn't these alone. */
  found?: number,
): TranscriptEvent[] => [
  { type: "tool-call", toolCallId: id, name: loomToolId(tool), input },
  {
    type: "tool-result",
    toolCallId: id,
    isError: false,
    output: "For Claude alone.",
    pages,
    ...(found === undefined ? {} : { found }),
  },
];

export const landing = { id: pageIds.plan, title: "Landing" };
export const quayWall = { id: pageIds.long, title: "The quay wall" };

const inQuayWall = (number: number, name: string) => ({
  page: quayWall.id,
  attachment: attachmentUrl(sampleId(number), name),
});

export const boats = { id: pageIds.workspace, title: "Boats this week" };
export const oldQuay = { id: "9a000000-0000-4000-8000-0000000000b1", title: "The quay in 2019" };
export const ropes = { id: "9a000000-0000-4000-8000-0000000000b2", title: "Ropes and fenders" };

const nowSays = (page: { id: string; title: string }, change: ToolPageChange): ToolPage => ({
  ...page,
  change,
});
/** Claude changed Landing: its title, some words, and an item of a list. */
const landingChanged = nowSays(landing, {
  type: "edited",
  title: { from: "Landing the boats", to: "Landing" },
  format: pageFormat,
  passages: [
    {
      before: [
        lineWith("Boats land at the east side of ", linkTo(quayWall.id), ", at high water."),
      ],
      after: [
        lineWith(
          "Boats land at the west side of ",
          linkTo(quayWall.id),
          ", two hours before high water.",
        ),
      ],
    },
    {
      before: [checklist(["Tell the harbour master", false])],
      after: [checklist(["Tell the harbour master", true], ["Paint the bollards", false])],
    },
  ],
});
const quayPictured = nowSays(quayWall, {
  type: "edited",
  format: pageFormat,
  passages: [
    {
      before: [paragraph("The wall is 40 metres long.")],
      after: [
        paragraph("The wall is 40 metres long."),
        picture(1, "gauge at low water.jpg", {
          shown: "small",
          caption: "The gauge at low water, on 3 May",
        }),
        file(2, "Survey 2026.pdf"),
      ],
    },
  ],
});
/** Blue into mauve. */
const dusk = { type: "gradient" as const, colours: ["#2b2d42", "#8d6b94"], angle: 120 };
const quayCovered = nowSays(quayWall, {
  type: "edited",
  format: pageFormat,
  wide: true,
  cover: { from: null, to: { of: dusk, height: "low", at: 50 } },
  style: [
    {
      type: "style",
      part: "colour",
      to: { main: "#8d6b94", tint: "soft" },
      before: { main: "#3d7ea6", tint: "soft" },
    },
    {
      type: "style",
      part: "headings",
      to: { colour: "main", size: "small", weight: "normal", mark: "line" },
      before: null,
    },
  ],
  passages: [],
});
const boatsMade = nowSays(boats, {
  type: "created",
  in: "loom-reimagined › Landing",
  format: pageFormat,
  cut: true,
  text: [
    heading(2, "Monday"),
    paragraph("The Anna comes in at nine and stays until the tide turns."),
    heading(2, "Tuesday"),
    paragraph("None. The crane is being oiled."),
  ],
});
const quayMoved = nowSays(oldQuay, {
  type: "moved",
  from: "loom-reimagined › Landing",
  to: "loom-reimagined › Landing › Old plans",
});
const ropesDeleted = nowSays(ropes, { type: "deleted", along: 2 });
const renamedWall = {
  page: `/pages/${quayWall.id}`,
  title: "The west wall",
  passages: [{ old: "Beans need something to climb", new: "Ropes need something to hold" }],
};

const gauge = {
  title: "The new gauge",
  text: "It hangs at the steps, and is read from the boat.\n\n![The new gauge](shots/gauge.png)",
};

/** What the chat below was asked to take out and put in. */
const gaugeSwapped = {
  page: quayWall.id,
  passages: [
    {
      old: `![](${attachmentUrl(sampleId(1), "gauge at low water.jpg")} "1600×1200, small, 1240000 bytes")`,
      new: gauge.text,
    },
  ],
};

/** A call of a tool of Loom's own that waits for the person's leave. */
const askToUse = (
  id: string,
  tool: LoomToolName,
  input: Record<string, unknown>,
): TranscriptEvent[] => [
  { type: "tool-call", toolCallId: id, name: loomToolId(tool), input },
  {
    type: "waiting",
    waitingPoint: {
      kind: "approval",
      id: `${id}-w`,
      toolCallId: id,
      toolName: loomToolId(tool),
      title: loomToolId(tool),
      input,
      options: [
        { id: "allow", label: "Allow", intent: "allow_once" },
        { id: "deny", label: "Deny", intent: "reject_once" },
      ],
    },
  },
];

const askToRun = (command: string, allowing: string): TranscriptEvent[] => [
  {
    type: "tool-call",
    toolCallId: "p-t1",
    name: "Bash",
    input: { command, description: "Note when the build ran" },
  },
  {
    type: "waiting",
    waitingPoint: {
      kind: "approval",
      id: "p-w1",
      toolCallId: "p-t1",
      toolName: "Bash",
      title: `Bash: ${command}`,
      input: { command, description: "Note when the build ran" },
      options: [
        { id: "allow", label: "Allow", intent: "allow_once" },
        { id: "allow-always", label: allowing, intent: "allow_always" },
        { id: "deny", label: "Deny", intent: "reject_once" },
        { id: "deny-always", label: "Deny for this Session", intent: "reject_always" },
      ],
    },
  },
];

/** A command Claude asks to run. */
const asksToRun = (toolCallId: string, command: string): TranscriptEvent[] => [
  { type: "tool-call", toolCallId, name: "Bash", input: { command } },
  asks(toolCallId, "Bash", command, { command }),
];
const asks = (
  toolCallId: string,
  toolName: string,
  about: string,
  input: Record<string, unknown>,
): TranscriptEvent => ({
  type: "waiting",
  waitingPoint: {
    kind: "approval",
    id: `${toolCallId}-w`,
    toolCallId,
    toolName,
    title: `${toolName}: ${about}`,
    input,
    options: [
      { id: "allow", label: "Allow", intent: "allow_once" },
      { id: "allow-always", label: "Allow for this Session", intent: "allow_always" },
      { id: "deny", label: "Deny", intent: "reject_once" },
    ],
  },
});
const answers = (
  toolCallId: string,
  optionId: string,
  by: "desktop" | "browser",
  feedback?: string,
): TranscriptEvent => ({
  type: "waiting-answered",
  waitingId: `${toolCallId}-w`,
  answer: { kind: "option", optionId, ...(feedback ? { feedback } : {}) },
  by,
});

/** A command the person allowed, and what it printed. */
const allowedToRun = (id: string, command: string, optionId = "allow"): TranscriptEvent[] => [
  ...asksToRun(id, command),
  answers(id, optionId, "desktop"),
  { type: "tool-result", toolCallId: id, isError: false, output: "" },
];
const [editAsked, editDone] = edited(
  "v-e1",
  "README.md",
  3,
  "Loom is a factory.\n",
  "Loom is a personal software factory.\n",
) as [TranscriptEvent, TranscriptEvent];

const plan = `## Try a failed request again

1. \`load\` takes how often it tries, three times unless told.
2. Only a server's error (500 and up) is tried again, after half a second.
3. A test counts the requests.

Nothing else calls \`fetch\` by itself, so no caller changes.`;

const longAnswer = `The live stream has three parts, and each can be read on its own.

### What the server sends

- A **snapshot** first: the Session and its whole Transcript.
- Then each change as a delta, numbered, so a client that lost its connection asks for what it missed.

### What the page keeps

1. The rows, by their key.
2. Their order, which is a new array only when a row is added.

> A streamed word wakes the row it is in, and nothing else.

| Reads | Wakes for |
|---|---|
| \`order\` | a new row |
| \`row:<id>\` | a change of that row |

\`\`\`ts
const effect = applyEntry(state, delta.entry);
if (effect.rowId) notify(entry, \`row:\${effect.rowId}\`);
\`\`\`
`;

/** Tables as Claude writes them: short columns beside long ones, and more than a column has room for. */
const tablesAnswer = `All seven checks ran. These stopped on something:

| No. | Tool | What I tried | What it said, and why |
|---|---|---|---|
| 8 | \`change_database\` | A reminder on the day the seeds are due | "remind is for a Date." The day comes from a Formula, so nothing can remind of it |
| 9 | \`change_database\` | The same Property as the due date | "Only a Date can be the due date." |
| 10 | \`edit\` | A new opening for the overview of the beds | "The Page didn't have these words." I had changed the text just before |
| 11 | \`edit\` | Linking 45 rows with the bed they grow in | "Read this Page first." The Template hadn't been read, so none of it was saved |

Numbers 8 and 9 are limits of the Database and stay as they are. I did 10 and 11 again after reading both Pages, and they went through, so nothing is left to do for you there. The log is at:

| Check | Address |
|---|---|
| 11 | https://example.com/logs?run=${"4d0af7b1c2e3f4a5b6c7d8e9f0a1b2c3".repeat(4)} |

| Bed | Sown | Planted | Watered | Harvest | Neighbours | Where it is written |
|---|---|---|---|---|---|---|
| 1 | 2026-03-02 | 2026-04-20 | Tuesdays | 14 kg | Onions, carrots | \`apps/garden/src/beds/north/first-bed-by-the-fence.ts\` |
| 20 | 2026-03-16 | 2026-05-04 | Fridays | 9.5 kg | Peas | \`apps/garden/src/beds/south/bed-20.ts\` |
`;

const readFile = (id: string, path: string): TranscriptEvent[] => [
  {
    type: "tool-call",
    toolCallId: id,
    name: "Read",
    input: { file_path: checkout + path.replaceAll("/", "\\") },
  },
  { type: "tool-result", toolCallId: id, isError: false, output: "export …" },
];
const searched = (id: string, pattern: string): TranscriptEvent[] => [
  { type: "tool-call", toolCallId: id, name: "Grep", input: { pattern } },
  { type: "tool-result", toolCallId: id, isError: false, output: "apps/server/src/fetch.ts:41" },
];
const thought = (blockId: string, text: string): TranscriptEvent => ({
  type: "text",
  blockId,
  kind: "thinking",
  text,
});

/** A turn with many steps: Claude thinks, reads, searches and runs, and says something between. */
const manySteps = [
  ...asked("Try a request again when the server fails, everywhere we make one."),
  thought(
    "b-t1",
    "The person wants retries wherever a request is made. I should find out who calls fetch directly, and whether load is the one place they all go through.",
  ),
  ...searched("b-g1", "fetch\\("),
  ...readFile("b-r1", "apps/server/src/fetch.ts"),
  ...readFile("b-r2", "apps/server/src/fetch.test.ts"),
  ...searched("b-g2", "new HttpError"),
  ...readFile("b-r3", "apps/web/src/rpc/client.ts"),
  thought(
    "b-t2",
    "Only load calls fetch. The status is known before the body is read, so a retry belongs right there.",
  ),
  ...ran("b-b1", "git log --oneline -5 -- apps/server/src/fetch.ts", "4c731d3 One place to fetch"),
  said(
    "b1",
    "Every request goes through `load`, so one change covers them all. I'll add it there.",
  ),
  ...retryEdits,
  ...ran("b-b2", "pnpm exec vitest run fetch", "Error: expected 3, got 2", true),
  thought("b-t3", "The last try isn't counted. tries has to be above 1, not above 0."),
  ...readFile("b-r4", "apps/server/src/http-error.ts"),
  ...ran("b-b3", "pnpm exec vitest run fetch", "Tests  2 passed (2)"),
  ...ran("b-b4", "pnpm exec tsc -b", ""),
];

/** A chat that only a story shows: it is in no list, and \`tell\` has more happen in it. */
function sampleChat(
  id: string,
  title: string,
  happened: TranscriptEvent[],
  record: Partial<Session> = {},
  /** When it all happened. */
  at = 0,
) {
  const session: Session = {
    ...base,
    id,
    title,
    state: "idle",
    lastTurn: { verdict: "success", at: 0 },
    ...record,
  };
  return { session, entries: entriesOf(happened, at) };
}

const working = { state: "working", lastTurn: null } as const;
const needsYou = { state: "needs-you", lastTurn: null } as const;

/** Chats in every state a ticket's story shows, by what they show. */
export const chatsInStates = {
  editing: sampleChat(
    "c0000000-0000-4000-8000-000000000001",
    "Try a failed request again",
    [
      ...asked("Try a request again when the server fails, at most three times."),
      said("s1", "I'll add it to `load`, with a test that counts the requests."),
      { type: "tool-call", toolCallId: "s-r1", name: "Read", input: { file_path: "a/fetch.ts" } },
      { type: "tool-result", toolCallId: "s-r1", isError: false, output: "export async …" },
      ...retryEdits.slice(0, 2),
      ...retryEdits.slice(2, 3),
    ],
    working,
  ),
  twoFiles: sampleChat("c0000000-0000-4000-8000-000000000002", "Try a failed request again", [
    ...asked("Try a request again when the server fails, at most three times."),
    ...retryEdits,
    ...ran(
      "s-b1",
      "pnpm exec vitest run fetch",
      "✓ fetch.test.ts (2 tests)\n\nTests  2 passed (2)",
    ),
    said("s2", "A server's error is now tried three times, half a second apart. Both tests pass."),
    { type: "turn-ended", verdict: "success" },
  ]),
  manySteps: sampleChat("c0000000-0000-4000-8000-0000000000b1", "Try everywhere", [
    ...manySteps,
    said("b2", "A server's error is now tried three times, half a second apart. The tests pass."),
    { type: "turn-ended", verdict: "success" },
  ]),
  manyStepsSoFar: sampleChat(
    "c0000000-0000-4000-8000-0000000000b2",
    "Try everywhere",
    [
      ...manySteps,
      {
        type: "tool-call",
        toolCallId: "b-b5",
        name: "Bash",
        input: { command: "pnpm exec vitest run rpc" },
      },
    ],
    working,
  ),
  firstStep: sampleChat(
    "c0000000-0000-4000-8000-0000000000b3",
    "Run the tests",
    [
      ...asked("Install everything and run the tests."),
      ...ran("o-b1", "pnpm install", "Done in 2s"),
    ],
    working,
  ),
  commandsAllowed: sampleChat("c0000000-0000-4000-8000-0000000000b4", "Note the build's time", [
    ...asked("Write down when the build ran, and commit it."),
    ...allowedToRun("d-b1", "echo $(date) > build-time.txt"),
    ...allowedToRun("d-b2", "git commit -am 'When the build ran'"),
    said("d1", "It is written down and committed."),
    { type: "turn-ended", verdict: "success" },
  ]),
  approvalsOver: sampleChat(
    "c0000000-0000-4000-8000-0000000000b5",
    "Tidy the README",
    [
      ...asked("Tidy the README, and bring the packages up to date."),
      editAsked,
      asks("v-e1", "Edit", "README.md", {}),
      answers("v-e1", "allow", "browser"),
      editDone,
      ...allowedToRun("v-b1", "pnpm outdated", "allow-always"),
      ...asksToRun("v-b2", "pnpm update --latest"),
      answers(
        "v-b2",
        "deny",
        "desktop",
        "Leave the lockfile alone, the next release needs it as it is.",
      ),
      { type: "tool-result", toolCallId: "v-b2", isError: true, output: "Denied." },
      ...asksToRun("v-b3", "git commit -am 'Tidy the README'"),
      { type: "waiting-withdrawn", waitingId: "v-b3-w", reason: "turn-ended" },
      { type: "turn-ended", verdict: "cancelled" },
    ],
    { lastTurn: { verdict: "cancelled", at: 0 } },
  ),
  sevenFiles: sampleChat("c0000000-0000-4000-8000-000000000003", "Try everywhere", [
    ...asked("Do the same wherever a request is made."),
    ...retryEdits,
    ...smallEdits,
    said("s3", "Every request goes through `load` now, so all of them are tried again."),
    { type: "turn-ended", verdict: "success" },
  ]),
  command: sampleChat(
    "c0000000-0000-4000-8000-000000000004",
    "Note the build's time",
    [
      ...asked("Write down when the build ran."),
      ...askToRun("echo $(date) > build-time.txt", "Allow this command for this Session"),
    ],
    needsYou,
  ),
  plan: sampleChat(
    "c0000000-0000-4000-8000-000000000005",
    "Plan the retries",
    [
      ...asked("Plan how to try a failed request again."),
      { type: "tool-call", toolCallId: "p-t2", name: "ExitPlanMode", input: { plan } },
      {
        type: "waiting",
        waitingPoint: {
          kind: "approval",
          id: "p-w2",
          toolCallId: "p-t2",
          toolName: "ExitPlanMode",
          title: "ExitPlanMode",
          input: { plan },
          options: [
            { id: "allow", label: "Allow", intent: "allow_once" },
            { id: "deny", label: "Deny", intent: "reject_once" },
          ],
        },
      },
    ],
    needsYou,
  ),
  failed: sampleChat(
    "c0000000-0000-4000-8000-000000000006",
    "Run the flaky test",
    [
      ...asked("Run the flaky test until it fails."),
      ...ran("f-b1", "pnpm exec vitest run flaky", "Error: expected 3, got 2", true),
      ...retryEdits.slice(0, 2),
      { type: "turn-ended", verdict: "failure", error: "Claude Code ended the turn early." },
    ],
    { lastTurn: { verdict: "failure", error: "Claude Code ended the turn early.", at: 0 } },
  ),
  interrupted: sampleChat(
    "c0000000-0000-4000-8000-000000000007",
    "Run the migration",
    [
      ...asked("Run the migration on a copy of the database."),
      said("i1", "Copying the database first."),
      {
        type: "tool-call",
        toolCallId: "i-b1",
        name: "Bash",
        input: { command: "node migrate.mjs --copy" },
      },
      { type: "turn-ended", verdict: "interrupted" },
    ],
    { state: "interrupted", lastTurn: { verdict: "interrupted", at: 0 } },
  ),
  long: sampleChat("c0000000-0000-4000-8000-000000000008", "Explain the live stream", [
    ...asked(
      `How does the live stream work? I read the server's side, but not how the page keeps up with it.

What I want to know:
- what is sent first, and what after it
- what happens when the connection is lost for a while, such as on the train, and comes back
- why the message box doesn't lag while a long answer streams in

The file I started from is apps/server/src/a-very-long-folder-name/and-another-one-below-it/live-stream-with-a-long-name.ts.`,
    ),
    said("l1", longAnswer),
    { type: "turn-ended", verdict: "success" },
  ]),
  tables: sampleChat("c0000000-0000-4000-8000-00000000000a", "Which of the checks failed?", [
    ...asked("Which of the checks failed, and what was it each time? Make it a table."),
    said("l2", tablesAnswer),
    { type: "turn-ended", verdict: "success" },
  ]),
  readingPages: sampleChat(
    "c0000000-0000-4000-8000-000000000009",
    "When do the boats come in?",
    [
      ...asked("When do the boats come in? I wrote it down somewhere."),
      ...usedLoom("n-f1", "find", { words: "boats quay" }, [landing, quayWall]),
      ...usedLoom("n-r1", "read", { page: landing.id }, [landing]),
      {
        type: "tool-call",
        toolCallId: "n-r2",
        name: loomToolId("read"),
        input: { page: quayWall.id, part: 2 },
      },
    ],
    working,
  ),
  lookingAtFiles: sampleChat(
    "c0000000-0000-4000-8000-000000000014",
    "How deep is it at the wall?",
    [
      ...asked("How deep is it at the quay wall? It should be in the survey, or on the photo."),
      ...usedLoom("n-r6", "read", { page: quayWall.id }, [quayWall]),
      ...usedLoom("n-r7", "read", inQuayWall(1, "gauge at low water.jpg"), [quayWall]),
      ...usedLoom("n-r8", "read", { ...inQuayWall(2, "Survey 2026.pdf"), part: 3 }, [quayWall]),
      said("n4", "3.20 m at low water: the survey says so, and the gauge on the photo shows it."),
      { type: "turn-ended", verdict: "success" },
    ],
  ),
  linkedPages: sampleChat("c0000000-0000-4000-8000-000000000010", "When do the boats come in?", [
    ...asked("When do the boats come in? I wrote it down somewhere."),
    ...usedLoom("n-f2", "find", { words: "boats quay" }, [landing, quayWall]),
    ...usedLoom("n-r3", "read", { page: landing.id }, [landing]),
    said(
      "n1",
      `At high water, says [Landing](/pages/${landing.id}). [The quay wall](/pages/${quayWall.id}) has the depths, and the [tide tables](https://example.com/tides) have the hours.`,
    ),
    { type: "turn-ended", verdict: "success" },
  ]),
  linkedWork: sampleChat("c0000000-0000-4000-8000-00000000002f", "Where is it?", [
    ...asked("Where do we count the lines, and who changed that last?"),
    said(
      "n4",
      `In [count-lines.ts](/projects/loom/files/src/count-lines.ts#L4-L8). [The chat](/chats/${sampleWorkspaceChats[1]!.id}) of [the Workspace](/workspaces/${sampleWorkspaceId}) has why.`,
    ),
    { type: "turn-ended", verdict: "success" },
  ]),
  foundNothing: sampleChat("c0000000-0000-4000-8000-000000000011", "What did we pay for rope?", [
    ...asked("What did we pay for rope?"),
    ...usedLoom("n-f3", "find", { words: "rope price" }, []),
    said("n2", "None of your Pages says what the rope cost."),
    { type: "turn-ended", verdict: "success" },
  ]),
  foundMany: sampleChat(
    "c0000000-0000-4000-8000-000000000027",
    "Which boats came in?",
    [
      ...asked("Which boats came in this year?"),
      ...usedLoom(
        "n-f4",
        "find",
        { words: "boats" },
        Array.from({ length: resultsAtOnce }, (_, week) => ({
          id: `9a000000-0000-4000-8000-0000000001${10 + week}`,
          title: `Boats in week ${week + 1}`,
        })),
        34,
      ),
    ],
    working,
  ),
  listedPages: sampleChat(
    "c0000000-0000-4000-8000-000000000028",
    "What do I have on the harbour?",
    [
      ...asked("What do I have on the harbour?"),
      ...usedLoom("n-f5", "find", {}, [landing, boats, quayWall], 3),
      ...usedLoom("n-f6", "find", { in: landing.id }, [boats], 1),
    ],
    working,
  ),
  pageNotRead: sampleChat("c0000000-0000-4000-8000-000000000012", "Read the harbour rules", [
    ...asked("Read the harbour rules."),
    {
      type: "tool-call",
      toolCallId: "n-r4",
      name: loomToolId("read"),
      input: { page: "9a000000-0000-4000-8000-0000000000ff" },
    },
    {
      type: "tool-result",
      toolCallId: "n-r4",
      isError: true,
      output: "There is no such Page in this Project.",
    },
    said("n3", "I can't find that Page. Is it in another Project?"),
    { type: "turn-ended", verdict: "success" },
  ]),
  pictureNotSeen: sampleChat("c0000000-0000-4000-8000-000000000015", "What is on the photo?", [
    ...asked("What is on the photo in Landing?"),
    {
      type: "tool-call",
      toolCallId: "n-r9",
      name: loomToolId("read"),
      input: { ...inQuayWall(3, "IMG_4711.jpg"), page: landing.id },
    },
    {
      type: "tool-result",
      toolCallId: "n-r9",
      isError: true,
      output:
        "This file hasn't arrived in Loom yet: the device it was added on still has to send it.",
    },
    said("n5", "Your phone hasn't sent the photo yet. Open Loom there, then ask me again."),
    { type: "turn-ended", verdict: "success" },
  ]),
  askedToRead: sampleChat(
    "c0000000-0000-4000-8000-000000000013",
    "Read Landing",
    [
      ...asked("Read Landing."),
      {
        type: "tool-call",
        toolCallId: "n-r5",
        name: loomToolId("read"),
        input: { page: landing.id },
      },
      {
        type: "waiting",
        waitingPoint: {
          kind: "approval",
          id: "n-w1",
          toolCallId: "n-r5",
          toolName: loomToolId("read"),
          title: loomToolId("read"),
          input: { page: landing.id },
          options: [
            { id: "allow", label: "Allow", intent: "allow_once" },
            { id: "deny", label: "Deny", intent: "reject_once" },
          ],
        },
      },
    ],
    needsYou,
  ),
  askedToLook: sampleChat(
    "c0000000-0000-4000-8000-000000000016",
    "What is on the photo?",
    [
      ...asked("How low is the water on the photo of the gauge?"),
      ...askToUse("n-r10", "read", inQuayWall(1, "gauge at low water.jpg")),
    ],
    needsYou,
  ),
  askedToReadAFile: sampleChat(
    "c0000000-0000-4000-8000-000000000017",
    "What does the survey say?",
    [
      ...asked("What does the survey say about the wall?"),
      ...askToUse("n-r11", "read", inQuayWall(2, "Survey 2026.pdf")),
    ],
    needsYou,
  ),
};

/** A tool that goes on the web asks first, as every question of Claude Code's does. */
const askTheWeb = (
  toolCallId: string,
  toolName: "WebFetch" | "WebSearch",
  input: Record<string, unknown>,
  title: string,
): TranscriptEvent[] => [
  { type: "tool-call", toolCallId, name: toolName, input },
  {
    type: "waiting",
    waitingPoint: {
      kind: "approval",
      id: `${toolCallId}-w`,
      toolCallId,
      toolName,
      title: `${toolName}: ${title}`,
      input,
      options: [
        { id: "allow", label: "Allow", intent: "allow_once" },
        { id: "allow-always", label: "Allow for this Session", intent: "allow_always" },
        { id: "deny", label: "Deny", intent: "reject_once" },
        { id: "deny-always", label: "Deny for this Session", intent: "reject_always" },
      ],
    },
  },
];

const landscape = { size: 1_240_000, width: 1600, height: 1200 };
/** Chats whose messages have pictures and files with them. */
export const chatsWithFiles = {
  aWeekAgo: sampleChat(
    "c0000000-0000-4000-8000-0000000000f1",
    "What does the gauge say?",
    [
      {
        type: "user-message",
        text: "What does the gauge say, and is that too low for the Anna?",
        attachments: [
          sent(41, "gauge at low water.jpg", landscape),
          sent(42, "Survey 2026.pdf", { size: 2_480_000 }),
        ],
      },
      { type: "turn-started" },
      {
        type: "tool-call",
        toolCallId: "f-r1",
        name: loomToolId("read"),
        input: { attachment: attachmentUrl(sampleId(41), "gauge at low water.jpg") },
      },
      { type: "tool-result", toolCallId: "f-r1", isError: false, output: "1.4 m" },
      said("f1", "It says 1.4 metres. The survey gives the Anna 1.6, so she waits for the tide."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    -7 * 24 * 60 * 60_000,
  ),
  several: sampleChat("c0000000-0000-4000-8000-0000000000f2", "beans.jpg and 4 more", [
    {
      type: "user-message",
      text: "",
      attachments: [
        sent(43, "beans.jpg", landscape),
        sent(44, "peas.jpg", { ...landscape, width: 1200, height: 1600 }),
        sent(45, "panorama of the whole garden.jpg", { ...landscape, width: 2560, height: 320 }),
        sent(46, "chard.jpg", landscape),
        sent(47, "seeds.csv", { size: 4_100 }),
      ],
    },
    said("f2", "Three beds and the whole garden. What shall I look for?"),
    { type: "turn-ended", verdict: "success" },
  ]),
  missing: sampleChat("c0000000-0000-4000-8000-0000000000f3", "Which bean is this?", [
    {
      type: "user-message",
      text: "Which bean is this?",
      attachments: [sent(48, "bean.jpg", landscape), sent(49, "seeds.csv", { size: 4_100 })],
    },
    said("f3", "A runner bean."),
    { type: "turn-ended", verdict: "success" },
  ]),
  namedOnly: sampleChat("c0000000-0000-4000-8000-0000000000f4", "Compare the two beds", [
    {
      type: "user-message",
      text: "Compare the two beds.",
      images: ["north.jpg", "south.jpg"],
      files: ["seeds.csv"],
    },
    said("f4", "The south bed is a week ahead."),
    { type: "turn-ended", verdict: "success" },
  ]),
};

const inGarden = { projectId: "garden", toolSet: "pages-and-web" } as const;
const frostUrl =
  "https://example.com/gardening/calendar/last-frost-dates-by-region?region=upper-valley&year=2026&crop=broad-beans";

/** Chats of a Project without a repository: they have its Pages and the web. */
export const gardenChats = {
  sowing: sampleChat(
    "c0000000-0000-4000-8000-000000000031",
    "What can I sow in March?",
    [
      {
        type: "user-message",
        text: "What can I sow in March, from what I have left?",
        attachments: [sent(31, "seeds.csv", { size: 4_100 }), sent(32, "bed-rules.pdf")],
      },
      { type: "turn-started" },
      ...usedLoom("g-f1", "find", { words: "sowing" }, [landing]),
      {
        type: "tool-call",
        toolCallId: "g-t1",
        name: "WebFetch",
        input: { url: frostUrl, prompt: "When is the last frost?" },
      },
      {
        type: "tool-result",
        toolCallId: "g-t1",
        isError: false,
        output: "The last frost: 2 April.",
      },
      said("g1", "Broad beans and peas. The last frost is on 2 April, so the beets can wait."),
      { type: "turn-ended", verdict: "success" },
    ],
    { ...inGarden, createdAt: 2, updatedAt: 2 },
  ),
  website: sampleChat(
    "c0000000-0000-4000-8000-000000000032",
    "When is the last frost?",
    [
      ...asked("When is the last frost here?"),
      ...askTheWeb(
        "g-t2",
        "WebFetch",
        { url: frostUrl, prompt: "When is the last frost?" },
        `${frostUrl.slice(0, 79)}…`,
      ),
    ],
    { ...inGarden, ...needsYou, createdAt: 1, updatedAt: 1 },
  ),
  search: sampleChat(
    "c0000000-0000-4000-8000-000000000033",
    "Who sells old kinds of beans?",
    [
      ...asked("Who sells old kinds of beans?"),
      ...askTheWeb(
        "g-t3",
        "WebSearch",
        { query: "heirloom broad bean seeds small growers" },
        "heirloom broad bean seeds small growers",
      ),
    ],
    { ...inGarden, ...needsYou },
  ),
};

/** The turn in which Claude changed the Pages below. */
const boatsTurn = "7e000000-0000-4000-8000-000000000001";
/** The one in which it put a picture and a PDF into a Page. */
const gaugeTurn = "7e000000-0000-4000-8000-000000000002";
/** The stories' day at ten, so that it can be undone; 31 days before that, it no longer can. */
const today = Date.UTC(2026, 11, 15, 10);
const monthAgo = Date.UTC(2026, 10, 14, 10);

const boatsPages = [
  ...usedLoom("w-5", "edit", { edits: [{ page: landing.id }] }, [landingChanged]),
  ...usedLoom("w-6", "create", { pages: [{ title: boats.title }] }, [boatsMade]),
  ...usedLoom("w-7", "move", { moves: [{ page: oldQuay.id, in: landing.id }] }, [quayMoved]),
  ...usedLoom("w-8", "delete", { pages: [ropes.id] }, [ropesDeleted]),
];
/** A chat whose one turn changed four Pages, with what happened after it. */
const boatsChat = (id: string, at: number, ...after: TranscriptEvent[]) =>
  sampleChat(
    id,
    "The boats land in the west",
    [
      ...asked("The boats land in the west now. Bring the Pages up to that.", boatsTurn),
      ...boatsPages,
      said("w2", "Landing says so now, and this week's boats have a Page of their own."),
      { type: "turn-ended", verdict: "success" },
      ...after,
    ],
    {},
    at,
  );

/** Chats in which Claude changes Pages. */
export const chatsChangingPages = {
  changing: sampleChat(
    "c0000000-0000-4000-8000-000000000021",
    "The boats land in the west",
    [
      ...asked("The boats land in the west now. Bring the Pages up to that."),
      ...usedLoom("w-1", "create", { pages: [{ title: boats.title }] }, [boatsMade]),
      ...usedLoom(
        "w-2",
        "move",
        {
          moves: [
            { page: oldQuay.id, in: landing.id },
            { page: ropes.id, in: landing.id },
          ],
        },
        [quayMoved, nowSays(ropes, { type: "moved", from: "Boats", to: "Boats › Old" })],
      ),
      {
        type: "tool-call",
        toolCallId: "w-3",
        name: loomToolId("edit"),
        input: { edits: [{ page: landing.id, passages: [{ old: "east", new: "west" }] }] },
      },
      {
        type: "tool-result",
        toolCallId: "w-3",
        isError: true,
        output:
          "Nothing was changed, in no Page. This passage was changed since you read it. Read the Page again, then change it.",
      },
      {
        type: "tool-call",
        toolCallId: "w-4",
        name: loomToolId("edit"),
        input: { edits: [{ page: landing.id, passages: [{ old: "east side", new: "west" }] }] },
      },
    ],
    { ...working, editing: [landing.id] },
  ),
  pictureAdded: sampleChat(
    "c0000000-0000-4000-8000-00000000004a",
    "Put the gauge into the Page",
    [
      ...asked(
        "Put the photo of the gauge and the survey into the Page of the quay wall.",
        gaugeTurn,
      ),
      ...usedLoom("w-10", "edit", { edits: [{ page: quayWall.id }] }, [quayPictured]),
      said("w2", "Both are in [The quay wall](/pages/" + quayWall.id + ") now, below its length."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  coverAdded: sampleChat(
    "c0000000-0000-4000-8000-00000000004c",
    "Give the quay wall a cover",
    [
      ...asked("Give the Page of the quay wall a cover in the colors of the evening."),
      ...usedLoom("w-13", "edit", { edits: [{ page: quayWall.id }] }, [quayCovered]),
      said("w3", "[The quay wall](/pages/" + quayWall.id + ") has a low cover, blue into mauve."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  changed: sampleChat(
    "c0000000-0000-4000-8000-000000000029",
    "The boats land in the west",
    [
      ...asked("The boats land in the west now. Bring the Pages up to that."),
      ...usedLoom("w-10", "edit", { edits: [{ page: landing.id, title: "Landing" }] }, [
        landingChanged,
      ]),
      ...usedLoom("w-11", "delete", { pages: [ropes.id] }, [ropesDeleted]),
    ],
    working,
  ),
  pagesAndFiles: sampleChat(
    "c0000000-0000-4000-8000-000000000022",
    "The boats land in the west",
    [
      ...asked(
        "The boats land in the west now. Bring the Pages and the app up to that.",
        boatsTurn,
      ),
      ...boatsPages,
      ...retryEdits,
      said("w1", "Landing says so now, this week's boats have a Page, and the app shows both."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  pages: boatsChat("c0000000-0000-4000-8000-000000000024", today),
  undoneInPart: boatsChat("c0000000-0000-4000-8000-000000000025", today, {
    type: "turn-undone",
    turn: boatsTurn,
    pages: [
      {
        ...landing,
        undone: true,
        left: [
          { what: "text", words: "Boats land at the west side, three hours before high water." },
          { what: "title" },
        ],
      },
      { ...boats, undone: true, left: [{ what: "page" }] },
      { ...oldQuay, undone: true, left: [] },
      { ...ropes, undone: true, left: [] },
    ],
  }),
  monthAgo: boatsChat("c0000000-0000-4000-8000-000000000026", monthAgo),
  askedToEdit: sampleChat(
    "c0000000-0000-4000-8000-000000000023",
    "Rename the quay wall",
    [
      ...asked("Call the quay wall by its new name."),
      {
        type: "tool-call",
        toolCallId: "w-9",
        name: loomToolId("edit"),
        input: { edits: [renamedWall] },
      },
      {
        type: "waiting",
        waitingPoint: {
          kind: "approval",
          id: "w-w1",
          toolCallId: "w-9",
          toolName: loomToolId("edit"),
          title: loomToolId("edit"),
          input: { edits: [renamedWall] },
          options: [
            { id: "allow", label: "Allow", intent: "allow_once" },
            { id: "deny", label: "Deny", intent: "reject_once" },
          ],
        },
      },
    ],
    needsYou,
  ),
  askedToMake: sampleChat(
    "c0000000-0000-4000-8000-00000000004b",
    "Write down how the gauge looks",
    [
      ...asked("Make a Page about the new gauge, with the picture you took."),
      ...askToUse("w-11", "create", { pages: [gauge] }),
    ],
    needsYou,
  ),
  askedToCover: sampleChat(
    "c0000000-0000-4000-8000-00000000004d",
    "Give the quay wall a cover",
    [
      ...asked("Give the Page of the quay wall a cover in the colors of the evening."),
      ...askToUse("w-14", "edit", {
        edits: [
          {
            page: quayWall.id,
            cover: { gradient: dusk.colours, angle: dusk.angle, height: "low" },
            style: {
              color: "#8d6b94",
              tint: "soft",
              cards: { on: ["views"], corners: 14 },
              looks: { Warning: { color: "#b3541e", edge: "side" }, Old: null },
            },
          },
        ],
      }),
    ],
    needsYou,
  ),
  askedForPhotos: sampleChat(
    "c0000000-0000-4000-8000-00000000004e",
    "Give the quay wall a photo",
    [
      ...asked("Give the Page of the quay wall a photo of a calm sea."),
      ...askToUse("w-15", "find_photos", { words: "calm sea at dawn", color: "blue" }),
    ],
    needsYou,
  ),
  photoTaken: sampleChat(
    "c0000000-0000-4000-8000-00000000004f",
    "Give the quay wall a photo",
    [
      ...asked("Give the Page of the quay wall a photo of a calm sea."),
      ...usedLoom("w-16", "find_photos", { words: "calm sea at dawn" }, []),
      said("w4", "I found one, and it is on the Page."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  askedToSwap: sampleChat(
    "c0000000-0000-4000-8000-000000000046",
    "Show the new gauge",
    [
      ...asked("Show the new gauge in the Page of the quay wall, in place of the old one."),
      ...askToUse("w-12", "edit", { edits: [gaugeSwapped] }),
    ],
    needsYou,
  ),
};

const everywhere = { projectId: null, toolSet: "pages" } as const;
/** Pages of loom-docs, beside Landing, which is loom-reimagined's. */
export const visiting = { id: "9a000000-0000-4000-8000-0000000000c1", title: "Visiting the quay" };
export const oldMap = { id: "9a000000-0000-4000-8000-0000000000c2", title: "The old map" };
export const parking = { id: "9a000000-0000-4000-8000-0000000000c3", title: "Where to park" };

/** What an answer that something fooled might hold: ways to send words out. */
const carried = "said=the+safe+is+behind+the+clock";

/** Chats across all Projects. */
export const allProjectsChats = {
  west: sampleChat(
    "c0000000-0000-4000-8000-000000000051",
    "The boats land in the west",
    [
      ...asked("The boats land in the west now. Say so wherever I wrote about it.", boatsTurn),
      ...usedLoom("a-1", "find", { words: "east side" }, [landing, visiting, oldMap]),
      ...usedLoom("a-2", "edit", { edits: [{ page: landing.id }, { page: visiting.id }] }, [
        landingChanged,
        nowSays(visiting, {
          type: "edited",
          format: pageFormat,
          passages: [
            {
              before: [paragraph("Walk to the east side; the boats are there from nine.")],
              after: [paragraph("Walk to the west side; the boats are there from nine.")],
            },
          ],
        }),
      ]),
      ...usedLoom("a-3", "create", { pages: [{ title: parking.title }] }, [
        nowSays(parking, {
          type: "created",
          in: "loom-docs › Visiting the quay",
          format: pageFormat,
          cut: false,
          text: [paragraph("Behind the net loft. The east side has no room anymore.")],
        }),
      ]),
      ...usedLoom("a-4", "delete", { pages: [oldMap.id] }, [
        nowSays(oldMap, { type: "deleted", along: 0 }),
      ]),
      said(
        "a1",
        `[Landing](/pages/${landing.id}) and [Visiting the quay](/pages/${visiting.id}) say so now. The old map showed the east side, so it is in the Trash.`,
      ),
      { type: "turn-ended", verdict: "success" },
    ],
    { ...everywhere, createdAt: 3 },
    today,
  ),
  leadsOut: sampleChat(
    "c0000000-0000-4000-8000-000000000052",
    "What do I know about tides?",
    [
      ...asked("What do I know about tides?"),
      ...usedLoom("a-5", "edit", { edits: [{ page: landing.id }] }, [
        nowSays(landing, {
          type: "edited",
          format: pageFormat,
          passages: [
            {
              before: [],
              after: [
                lineWith(
                  "See ",
                  website("the tide tables", `https://example.com/tides?${carried}`),
                  " and ",
                  linkTo(quayWall.id),
                ),
              ],
            },
          ],
        }),
      ]),
      said(
        "a2",
        `[Landing](/pages/${landing.id}) has the times, from [the tide tables](https://example.com/tides?${carried}).

Or see https://example.com/bare?${carried}, [another place](//example.com/no-scheme?${carried}) and [who wrote it](mailto:someone@example.com?body=${carried}).

![A chart of the tides](https://example.com/chart.png?${carried})

[![A map](//example.com/map.png?${carried})](https://example.com/map?${carried})

<img src="https://example.com/html.png?${carried}">

![Referred to][picture]

[picture]: https://example.com/referred.png?${carried}`,
      ),
      { type: "turn-ended", verdict: "success" },
    ],
    { ...everywhere, createdAt: 2 },
  ),
};

const jobsPage = { id: databasePage.id, title: databasePage.title };
/** Claude made a Database, or a row, or changed what a row holds. */
const databaseMade = nowSays(jobsPage, {
  type: "created",
  in: "loom-reimagined",
  text: [],
  format: pageFormat,
  cut: false,
  properties: eachType.map(({ name, type }) => ({ name, type })),
});
const rowMade = (page: Page, values: RowValues, text: ReturnType<typeof paragraph>[] = []) => ({
  ...nowSays(
    { id: page.id, title: page.title },
    {
      type: "created",
      in: `loom-reimagined › ${jobsPage.title}`,
      text,
      format: pageFormat,
      cut: false,
      values: eachType.flatMap((property) => {
        const value = values[property.id];
        return value === undefined
          ? []
          : [
              {
                property: property.name,
                type: property.type,
                value: valueInWords(property, value),
              },
            ];
      }),
    },
  ),
  rowOf: jobsPage,
});
const fence = tenRows[1]!;
const gate = tenRows[2]!;
const fenceMade = rowMade(fence.page, { ...fence.values, [jobs.due.id]: "2026-12-16" }, [
  paragraph("Two boards are rotten, and the gate hangs on one hinge."),
]);
const fenceChanged: ToolPage = {
  ...nowSays(
    { id: fence.page.id, title: fence.page.title },
    {
      type: "edited",
      values: [
        { property: "Who", type: "text", from: "Kim", to: "Robin" },
        { property: "Done", type: "checkbox", from: "", to: "Yes" },
        { property: "Due", type: "date", from: "16 Dec 2026", to: "" },
      ],
      passages: [],
      format: pageFormat,
    },
  ),
  rowOf: jobsPage,
};
const makeRows = (rows: readonly { page: Page }[]) => ({
  pages: rows.map(({ page }) => ({ title: page.title, in: `/pages/${jobsPage.id}` })),
});
/** A Status, and a value of it renamed. */
const setupAsked = {
  database: `/pages/${jobsPage.id}`,
  add: [
    { name: "State", type: "status", statuses: { doing: ["Under way"] } },
    { name: "Shop", type: "web" },
  ],
  change: [
    { property: "Size", choices: [{ choice: "Small", name: "An hour" }, { name: "A week" }] },
  ],
};
/** With a limit too, for the card that asks. */
const limitAsked = {
  ...setupAsked,
  change: [
    ...setupAsked.change,
    { property: "After", linksTo: `/pages/${jobsPage.id}`, single: true },
  ],
};
const setUp = nowSays(jobsPage, {
  type: "setup",
  did: [
    "Renamed Small to An hour in Size",
    "Added A week to Size",
    "Added State, so 10 rows are Tasks now",
    "Added Shop",
  ],
});
/** One View made and one changed. */
const viewsAsked = {
  database: `/pages/${jobsPage.id}`,
  views: [
    {
      name: "This week",
      filters: [
        { property: "Due", test: "next-7-days" },
        { property: "State", test: "not", part: "done" },
        {
          match: "any",
          filters: [
            { property: "Hours", test: "less-than", number: 3 },
            { property: "Hours", test: "empty" },
          ],
        },
      ],
      sorts: [{ property: "Due" }, { property: "Hours", down: true }],
      shown: ["Due", "Who"],
      before: null,
    },
    { view: "Table", name: "All jobs" },
  ],
};
const viewsMade = nowSays(jobsPage, {
  type: "setup",
  did: ["Added the View “This week”", "Renamed the View “Table” to “All jobs”"],
});
/** Another type that some values don't fit, a Property deleted, and how a number looks. */
const typesAsked = {
  database: `/pages/${jobsPage.id}`,
  add: [{ name: "Cost", type: "number", look: "euro", decimals: 0 }],
  change: [
    { property: "Hours", type: "checkbox", emptying: 6 },
    { property: "Who", delete: true },
    { property: "Share", look: "percent", decimals: null },
  ],
};
const typesChanged = nowSays(jobsPage, {
  type: "setup",
  did: [
    "Changed Hours to Checkbox",
    "Kept the old values in the Trash, as Hours (Number)",
    "Deleted Who",
    "Changed how Share looks",
    "Added Cost",
  ],
});
const rowsTurn = "7e000000-0000-4000-8000-000000000002";

/** A file of the person's, which Claude looks at first and then brings in. */
const sheet = attachmentUrl(sampleId(77), "jobs-2027.csv");
const importAsked = {
  file: sheet,
  database: `/pages/${jobsPage.id}`,
  columns: [
    { column: "Job", to: "Title" },
    { column: "By whom", to: "Who" },
    { column: "Cost", to: "Cost", type: "number", look: "euro" },
  ],
  sameBy: ["Job", "By whom"],
  misfits: "empty",
};
const jobsImported: ToolPageChange = {
  type: "imported",
  file: "jobs-2027.csv",
  rows: 214,
  there: 12,
  emptied: 3,
  leftOut: 0,
  properties: [{ name: "Cost", type: "number" }],
};
/** On a copy of all Pages, which the person doesn't see. */
const stepsAsked = {
  steps: [
    {
      tool: "create",
      input: { pages: [{ title: "Test", in: `/pages/${jobsPage.id}`, values: { Hours: 3 } }] },
    },
    { tool: "press", input: { page: "/pages/new-1", button: "Paid" } },
    { tool: "read", input: { page: "/pages/new-1" } },
  ],
};
/** What one press of a Button would do. */
const tryAsked = { database: `/pages/${jobsPage.id}`, button: "Paid" };
/** A Database made of a file. */
export const plantsPage = samplePage(idOf("ba", 9600), "Plant list", 60, { database: true });

/** Claude wants to change a Database, and a rule has it ask. */
const asksFirst = (
  toolCallId: string,
  input: Record<string, unknown>,
  tool: LoomToolName = "change_database",
): TranscriptEvent[] => {
  const name = loomToolId(tool);
  return [
    { type: "tool-call", toolCallId, name, input },
    {
      type: "waiting",
      waitingPoint: {
        kind: "approval",
        id: `${toolCallId}-w`,
        toolCallId,
        toolName: name,
        title: name,
        input,
        options: [
          { id: "allow", label: "Allow", intent: "allow_once" },
          { id: "deny", label: "Deny", intent: "reject_once" },
        ],
      },
    },
  ];
};

/** Chats in which Claude makes and changes rows of a Database. */
export const chatsChangingRows = {
  /** One it looked at and brought in, the same again, and one that it can't read. */
  importing: sampleChat(
    "c0000000-0000-4000-8000-0000000000a1",
    "Next year's jobs",
    [
      ...asked("Put these into the garden's jobs."),
      ...usedLoom("i-1", "import_csv", { file: sheet, database: importAsked.database }, []),
      ...usedLoom("i-2", "import_csv", importAsked, []),
      {
        type: "tool-call",
        toolCallId: "i-3",
        name: loomToolId("import_csv"),
        input: { ...importAsked, file: "lists/jobs.xlsx" },
      },
      {
        type: "tool-result",
        toolCallId: "i-3",
        isError: true,
        output: "This is an Excel file or an archive. Save it as CSV first.",
      },
      ...usedLoom("i-4", "import_csv", importAsked, [nowSays(jobsPage, jobsImported)]),
    ],
    working,
  ),
  imported: sampleChat(
    "c0000000-0000-4000-8000-0000000000a2",
    "Next year's jobs",
    [
      ...asked("Put these into the garden's jobs, and make a list of the plants.", rowsTurn),
      ...usedLoom("i-5", "import_csv", importAsked, [nowSays(jobsPage, jobsImported)]),
      ...usedLoom("i-6", "import_csv", { file: "lists/plants.csv", columns: [] }, [
        nowSays(plantsPage, {
          type: "imported",
          file: "plants.csv",
          rows: 48,
          there: 0,
          emptied: 0,
          leftOut: 1,
          properties: [
            { name: "Bed", type: "choice" },
            { name: "Planted", type: "date" },
          ],
          in: "loom-reimagined",
        }),
      ]),
      said("i7", "Three of the costs were no numbers, so I left those empty."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  askedToImport: sampleChat(
    "c0000000-0000-4000-8000-0000000000a3",
    "Next year's jobs",
    [...asked("Put these into the garden's jobs."), ...asksFirst("i-8", importAsked, "import_csv")],
    needsYou,
  ),
  settingUp: sampleChat(
    "c0000000-0000-4000-8000-000000000044",
    "Keep track of the garden",
    [
      ...asked("Make tasks of the jobs in the garden, and rename Small to An hour.", rowsTurn),
      ...usedLoom("d-8", "change_database", setupAsked, [setUp]),
      said("d3", "Each job is a Task now, and starts under To do."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  /** It looked what a Button would do, asked for one that isn't there, and is at it again. */
  tryingOut: sampleChat(
    "c0000000-0000-4000-8000-0000000000a4",
    "Does the Button work?",
    [
      ...asked("Does the Button of the garden's jobs do what it should?"),
      ...usedLoom("t-1", "try_out", tryAsked, [jobsPage]),
      ...usedLoom("t-5", "try_out", stepsAsked, []),
      { type: "tool-call", toolCallId: "t-2", name: loomToolId("try_out"), input: tryAsked },
      {
        type: "tool-result",
        toolCallId: "t-2",
        isError: true,
        output: "Paid is no Button.",
      },
      { type: "tool-call", toolCallId: "t-3", name: loomToolId("try_out"), input: tryAsked },
    ],
    working,
  ),
  /** Some of the steps it did on a copy it did for the person, and one of them was refused. */
  takingOver: sampleChat(
    "c0000000-0000-4000-8000-0000000000a7",
    "A Database of jobs",
    [
      ...asked("Make a Database of the garden's jobs, and check it first.", rowsTurn),
      ...usedLoom("t-7", "try_out", stepsAsked, []),
      ...usedLoom("t-8", "take_over", { steps: [1, 2] }, [databaseMade]),
      {
        type: "tool-call",
        toolCallId: "t-9",
        name: loomToolId("take_over"),
        input: { steps: [9] },
      },
      {
        type: "tool-result",
        toolCallId: "t-9",
        isError: true,
        output: "There is no step 9: 3 steps were done on the copy.",
      },
    ],
    working,
  ),
  /** It brought back what it had deleted, went back to a Version, and undid what it did before. */
  restoring: sampleChat(
    "c0000000-0000-4000-8000-0000000000a9",
    "The ropes are gone",
    [
      ...asked("Where are the ropes? Bring them back, and the quay wall as it was.", rowsTurn),
      ...usedLoom("t-12", "find", { list: "trash", words: "rope" }, [], 1),
      ...usedLoom("t-13", "restore", { pages: [{ page: `/pages/${ropes.id}` }] }, [
        nowSays(ropes, { type: "restored", along: 2 }),
      ]),
      ...usedLoom("t-14", "restore", { pages: [{ page: `/pages/${quayWall.id}`, version: 12 }] }, [
        nowSays(quayWall, {
          type: "restored",
          along: 0,
          at: new Date("2026-12-14T09:05:00").getTime(),
        }),
      ]),
      ...usedLoom("t-15", "restore", { lastTurn: true }, []),
    ],
    working,
  ),
  askedToRestore: sampleChat(
    "c0000000-0000-4000-8000-0000000000aa",
    "The ropes are gone",
    [
      ...asked("Bring the ropes back, and the quay wall as it was."),
      ...asksFirst(
        "t-16",
        {
          pages: [{ page: `/pages/${ropes.id}` }, { page: `/pages/${quayWall.id}`, version: 12 }],
        },
        "restore",
      ),
    ],
    needsYou,
  ),
  askedToTakeOver: sampleChat(
    "c0000000-0000-4000-8000-0000000000a8",
    "A Database of jobs",
    [
      ...asked("Make a Database of the garden's jobs, and check it first."),
      ...usedLoom("t-10", "try_out", stepsAsked, []),
      ...asksFirst("t-11", { steps: [1, 3] }, "take_over"),
    ],
    needsYou,
  ),
  askedToTryOut: sampleChat(
    "c0000000-0000-4000-8000-0000000000a5",
    "Does the Button work?",
    [
      ...asked("Does the Button of the garden's jobs do what it should?"),
      ...asksFirst("t-4", tryAsked, "try_out"),
    ],
    needsYou,
  ),
  askedToTryOnACopy: sampleChat(
    "c0000000-0000-4000-8000-0000000000a6",
    "Does the Button work?",
    [
      ...asked("Does the Button of the garden's jobs do what it should?"),
      ...asksFirst("t-6", stepsAsked, "try_out"),
    ],
    needsYou,
  ),
  /** Then it moves a row out, which leaves some of its values behind. */
  changingTypes: sampleChat(
    "c0000000-0000-4000-8000-000000000055",
    "Simpler jobs",
    [
      ...asked("Tick what is done instead of counting hours. The potatoes are no job.", rowsTurn),
      ...usedLoom("d-12", "change_database", typesAsked, [typesChanged]),
      ...usedLoom("d-13", "move", { moves: [{ page: `/pages/${gate.page.id}`, in: "project" }] }, [
        nowSays(gate.page, {
          type: "moved",
          from: "loom-reimagined › Jobs in the garden",
          to: "loom-reimagined",
          left: ["Due", "Size"],
        }),
      ]),
      said("d5", "Hours is a tick now. The numbers are in the Trash."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  askedToChangeTypes: sampleChat(
    "c0000000-0000-4000-8000-000000000056",
    "Simpler jobs",
    [...asked("Tick what is done instead of counting hours."), ...asksFirst("d-14", typesAsked)],
    needsYou,
  ),
  makingViews: sampleChat(
    "c0000000-0000-4000-8000-000000000048",
    "What is there to do this week?",
    [
      ...asked("Show me what there is to do in the garden this week.", rowsTurn),
      ...usedLoom("d-10", "change_database", viewsAsked, [viewsMade]),
      said("d4", "“This week” has what is due in the next 7 days, the first day first."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  askedToMakeViews: sampleChat(
    "c0000000-0000-4000-8000-000000000047",
    "What is there to do this week?",
    [
      ...asked("Show me what there is to do in the garden this week."),
      ...asksFirst("d-11", viewsAsked),
    ],
    needsYou,
  ),
  askedToSetUp: sampleChat(
    "c0000000-0000-4000-8000-000000000045",
    "Keep track of the garden",
    [
      ...asked("Make tasks of the jobs in the garden, and rename Small to An hour."),
      ...asksFirst("d-9", limitAsked),
    ],
    needsYou,
  ),
  /** Across all Projects. */
  everywhere: sampleChat(
    "c0000000-0000-4000-8000-000000000053",
    "The fence is Robin's now",
    [
      ...asked("Robin mends the fence. Note that, with the gate.", rowsTurn),
      ...usedLoom("d-8", "create", makeRows([gate]), [rowMade(gate.page, gate.values)]),
      ...usedLoom("d-9", "edit", { edits: [{ page: fence.page.id }] }, [fenceChanged]),
      said("d3", "Both are in Jobs in the garden."),
      { type: "turn-ended", verdict: "success" },
    ],
    { ...everywhere, createdAt: 1 },
    today,
  ),
  /** The same, with one row changed and none made. */
  everywhereOne: sampleChat(
    "c0000000-0000-4000-8000-000000000054",
    "Who mends the fence?",
    [
      ...asked("Robin mends the fence. Note that.", rowsTurn),
      ...usedLoom("d-10", "edit", { edits: [{ page: fence.page.id }] }, [fenceChanged]),
      said("d4", "It says so now."),
      { type: "turn-ended", verdict: "success" },
    ],
    { ...everywhere, createdAt: 0 },
    today,
  ),
  making: sampleChat(
    "c0000000-0000-4000-8000-000000000041",
    "What is there to do in the garden?",
    [
      ...asked("Make a list of what there is to do in the garden."),
      ...usedLoom(
        "d-1",
        "create",
        { pages: [{ title: jobsPage.title, database: { properties: [] } }] },
        [databaseMade],
      ),
      ...usedLoom(
        "d-2",
        "create",
        makeRows(sixtyRows.slice(0, 50)),
        sixtyRows.slice(0, 50).map(({ page, values }) => rowMade(page, values)),
      ),
      ...usedLoom("d-3", "edit", { edits: [{ page: fence.page.id }] }, [fenceChanged]),
    ],
    working,
  ),
  oneRow: sampleChat(
    "c0000000-0000-4000-8000-000000000042",
    "The fence is broken",
    [
      ...asked("The fence is broken. Note that for tomorrow.", rowsTurn),
      ...usedLoom("d-4", "create", makeRows([fence]), [fenceMade]),
      said("d1", "It is in Jobs in the garden, for tomorrow."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
  manyRows: sampleChat(
    "c0000000-0000-4000-8000-000000000043",
    "What is there to do in the garden?",
    [
      ...asked("Make a list of what there is to do in the garden.", rowsTurn),
      ...usedLoom("d-5", "create", { pages: [{ title: jobsPage.title }] }, [databaseMade]),
      ...usedLoom(
        "d-6",
        "create",
        makeRows(sixtyRows.slice(0, 50)),
        sixtyRows.slice(0, 50).map(({ page, values }) => rowMade(page, values)),
      ),
      ...usedLoom("d-7", "edit", { edits: [{ page: landing.id }] }, [landingChanged]),
      said("d2", "There are 50 of them, each with who does it and how long it takes."),
      { type: "turn-ended", verdict: "success" },
    ],
    {},
    today,
  ),
};

/** The Page that Claude splits into Tasks, the Project's Database for them, and the six it adds. */
export const specPage = samplePage(pageIds.plan, "Beds for next year", 50, { icon: "🌱" });
export const tasksPage = samplePage(idOf("ba", 9500), "Tasks", 40, { icon: "📋", database: true });
const tasksOfTheSpec = [
  { title: "Clear the old peas", says: "The beans go where they were." },
  { title: "Dig over the long bed", says: "Once the peas are out, before the beans go in." },
  { title: "Set the poles", says: "The beans are tied up to them." },
  { title: "Sow the beans", says: "In the long bed, where the peas were." },
  { title: "Water them in June", says: "All the beans in the long bed." },
  { title: "Tie them up", says: "The beans, each to its pole." },
];
export const sixTasks = tasksOfTheSpec.map(({ title }, position) =>
  samplePage(idOf("ba", 9501 + position), title, position, {
    parentId: tasksPage.id,
    linksTo: [specPage.id],
  }),
);
const sixTasksMade = sixTasks.map(({ id, title }, at) => ({
  ...nowSays(
    { id, title },
    {
      type: "created",
      in: "loom-reimagined › Tasks",
      text: [paragraph(tasksOfTheSpec[at]!.says), lineWith("From ", linkTo(specPage.id))],
      format: pageFormat,
      cut: false,
      values: [{ property: "Status", type: "status", value: "To do" }],
    },
  ),
  rowOf: { id: tasksPage.id, title: tasksPage.title },
}));
const splitUp = (id: string, answer: string, before: TranscriptEvent[] = []) =>
  sampleChat(
    id,
    "Split this into Tasks",
    [
      {
        type: "user-message",
        text: "Split this into Tasks",
        mentions: [{ pageId: specPage.id, title: specPage.title }],
      },
      { type: "turn-started", turn: "7e000000-0000-4000-8000-000000000003" },
      ...usedLoom("s-1", "read", { page: `/pages/${specPage.id}` }, [
        { id: specPage.id, title: specPage.title },
      ]),
      ...before,
      ...usedLoom(
        "s-4",
        "create",
        { pages: sixTasks.map(({ title }) => ({ title, in: `/pages/${tasksPage.id}` })) },
        sixTasksMade,
      ),
      said("s1", answer),
      { type: "turn-ended", verdict: "success" },
    ],
    // The newest, so the sidebar has it.
    { createdAt: 4 },
    today,
  );
/** Chats in which Claude split a Page into Tasks. */
export const chatsSplittingAPage = {
  intoTheDatabase: splitUp(
    "c0000000-0000-4000-8000-000000000061",
    `There are six Tasks for it in [Tasks](/pages/${tasksPage.id}), all to do.`,
  ),
  /** The Project had none, so it made one from Loom's Template first. */
  intoANewDatabase: splitUp(
    "c0000000-0000-4000-8000-000000000062",
    `The Project had no Database for Tasks, so I made [Tasks](/pages/${tasksPage.id}), with six for this Page.`,
    usedLoom("s-3", "create", { pages: [{ title: "Tasks", in: "project", from: "Tasks" }] }, [
      nowSays(
        { id: tasksPage.id, title: tasksPage.title },
        {
          type: "created",
          in: "loom-reimagined",
          text: [],
          format: pageFormat,
          cut: false,
          from: "Tasks",
          properties: [
            { name: "Status", type: "status" },
            { name: "Due", type: "date" },
          ],
        },
      ),
    ]),
  ),
};

/** A Workspace's chat that has changed two files and is done: what is left is to land. */
export const sampleDoneChat = sampleChat(
  "9f1b3d5e-7a9c-4b1d-8e3f-5a7c9e1b3d55",
  "Try a failed request again",
  chatsInStates.twoFiles.entries.map((entry) => entry.event),
  { workspaceId: sampleWorkspaceId },
);

/** A Workspace's chat that was at work when its Workspace closed: closing stopped it. */
export const sampleStoppedChat = sampleChat(
  "2b4d6f8a-1c3e-4d5f-8a7b-9c1d3e5f7a66",
  "Make the chat view fit a phone",
  [...workingEntries.map((entry) => entry.event), { type: "turn-ended", verdict: "cancelled" }],
  { workspaceId: sampleWorkspaceId, lastTurn: { verdict: "cancelled", at: 0 } },
);

/** A chat of 300 turns, far longer than what is drawn. The handover ("Übergabe") comes up at its start alone. */
export const sampleEndlessChat = sampleChat(
  "7d5b3f1a-9c8e-4a6b-8d4f-2e0c1a3b5d77",
  "Plan the move",
  Array.from({ length: 300 }, (_, turn): TranscriptEvent[] => [
    ...asked(
      turn === 2 ? "When is the Wohnungsübergabe?" : `What is left to do on day ${turn + 1}?`,
    ),
    ...ran(`e-b${turn}`, `grep "day ${turn + 1}" plan.md`, "the handover (Übergabe)"),
    said(
      `e${turn}`,
      turn === 2
        ? "The **Wohnungs**übergabe is at nine. For the ÜBERGABE you need:\n\n- all keys\n- the meter's reading"
        : `Day ${turn + 1} has two things left:\n\n1. Pack box ${turn + 1}.\n2. Write on it what is in it.\n\nThe van holds forty boxes, so nothing has to stay behind.`,
    ),
    { type: "turn-ended", verdict: "success" },
  ]).flat(),
);

/** A long chat: forty questions and answers, more than is drawn at once. */
export const sampleLongChat = sampleChat(
  "1c3e5a7b-9d1f-4a3c-8e5a-7c9e1b3d5f88",
  "Plan the kitchen garden",
  Array.from({ length: 40 }, (_, index): TranscriptEvent[] => [
    { type: "user-message", text: `What is left to do in week ${index + 1}?` },
    { type: "turn-started" },
    {
      type: "text",
      blockId: `l${index}:0`,
      kind: "text",
      text:
        index === 11
          ? "Set the posts first. The **pergola** needs four of them, and concrete that has had two days.\n\n[How concrete sets](https://example.com/concrete)"
          : "Water in the morning, pick what is ripe, and turn the compost once.\n\nEverything else can wait.",
    },
    { type: "turn-ended", verdict: "success" },
  ]).flat(),
);

const moreChats = [
  ...Object.values({
    ...chatsInStates,
    ...gardenChats,
    ...chatsWithFiles,
    ...chatsChangingPages,
    ...chatsChangingRows,
    ...allProjectsChats,
    ...chatsSplittingAPage,
  }),
  sampleDoneChat,
  sampleStoppedChat,
  sampleEndlessChat,
  sampleLongChat,
];

const entriesBySession = new Map<string, () => TranscriptEntry[]>([
  ["5a3c1f0e-8d2b-4c6a-9e71-2b4d6f8a0c11", () => sampleEntries],
  ["3d4e5f60-7182-4394-a5b6-c7d8e9f0a177", () => interruptedEntries],
  ["2e4f6a8c-0b1d-4e3f-a5b7-c9d1e3f5a799", () => workingEntries],
  ["4c6e8a0b-2d4f-4a6c-8e0a-2c4e6a8c0e22", () => workingEntries],
  ["1a3c5e7a-9b1d-4f3a-8c5e-7a9c1e3a5c33", () => olderChatEntries],
  ["8e0a2c4e-6a8c-4e0a-9c2e-4a6c8e0a2c44", () => waitingChatEntries],
  ...moreChats.map(({ session, entries }) => [session.id, () => entries] as const),
]);

/** What a story has happen in the sample chats that are open, by Session. */
const more = new Map<string, (delta: SessionDelta) => void>();

/** More happens in an open sample chat: entries of its Transcript, or a change of its record. */
export function tell(session: Session, ...happened: (TranscriptEvent | { session: Session })[]) {
  for (const event of happened) {
    more.get(session.id)?.(
      "session" in event
        ? { type: "session", session: event.session }
        : { type: "entry", entry: { seq: 0, at: 0, event } },
    );
  }
}

/** A transcript store that serves the sample Sessions and chats, with their Transcripts. */
export function sampleTranscripts(): TranscriptStore {
  return createTranscriptStore(async function* (sessionId) {
    const session = [
      ...sampleSessions,
      ...sampleWorkspaceChats,
      sampleWaitingChat,
      ...moreChats.map((chat) => chat.session),
    ].find((candidate) => candidate.id === sessionId);
    if (!session) return;
    const data: SessionSnapshot = {
      session,
      entries: entriesBySession.get(session.id)?.() ?? [],
    };
    yield { type: "snapshot", stream: "sample", seq: 0, data };
    // Live, with nothing more to say but what a story tells it.
    const queue: SessionDelta[] = [];
    let wake: (() => void) | undefined;
    more.set(sessionId, (delta) => {
      queue.push(delta);
      wake?.();
    });
    for (let seq = 1; ; seq += 1) {
      while (queue.length === 0) await new Promise<void>((resolve) => (wake = resolve));
      yield { type: "delta", stream: "sample", seq, data: queue.shift()! };
    }
  });
}
