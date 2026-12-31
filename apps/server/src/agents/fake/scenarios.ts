// Scripted agent turns, shared by the fake adapter (fake-adapter.ts) and the
// stand-in Claude Code CLI the Claude adapter is tested against
// (claude/testing/fake-claude.ts). A message's first word picks its turn:
//
//   approve …   a Write that asks for approval, then "Done."
//   write <file> <text>   a Write of <text> to <file> that asks for approval,
//               then "Wrote <file>."
//   edit …      an Edit that asks for approval, then "Edited."
//   shell <command>   a Bash of <command> that asks for approval, then "Ran it.";
//               for one with a `$(…)`, Claude Code suggests no permission rule
//   visit <url>   a WebFetch that asks for approval, then "Read it."
//   search <words>   a WebSearch that asks for approval, then "Looked it up."
//   agent …     a subagent of the agent's own
//   skill <message>   a skill that works in a subagent: the turn of <message>, in it
//   mcp …       a tool of an MCP server that asks for approval, then "Noted."
//   loom <tool> <input as JSON>   a call of one of Loom's own tools, which really
//               answers it, then "Looked."; each further line that starts with
//               "loom", "shell", "write" or "edit" makes one more call. In an input
//               "/pages/made" is the first Page this turn made: only the fake adapter
//               knows which, as a model reads it in the answer
//   told        what the agent was told of Loom's tools from the start
//   instructed  what the person wants of every chat, as it was told: "Instructed: …"
//   reasoning   how much the agent was told to reason: "Reasoning: high."
//   ask …       a question with two options, then "You chose <answer>."
//   hang …      counts "1 2 3 …" until the turn is stopped
//   fail …      a turn that fails
//   draft …     a commit message for the diff that follows: "Change <its files>"
//   sum …       a Result for the diff that follows: "It changed <its files>."; of a
//               change to fail.txt it fails, and of one to hang.txt it never comes
//   fill …      what Claude puts into a row: an answer for each line "- 1: …", which is
//               the word after "say" in it, or null; a row that says "failing" fails, and
//               of one that says "hanging" it never comes
//   anything else is echoed: "You said: <message>"
//
// Context mentions (`@path` lines, which a composer's chips put first) are
// skipped: the words after them pick the turn.
//
// The stand-in CLI runs this file under Node's type stripping, so it may use
// only erasable TypeScript and must import nothing.

export type FakeStep =
  | { kind: "say"; text: string }
  | {
      kind: "tool";
      name: string;
      input: Record<string, unknown>;
      /** What the tool reports when allowed. */
      output: string;
      /** Asks for approval unless the Session has full access. */
      needsApproval: boolean;
      /** A call Claude Code suggests no permission rule for. */
      suggestsNoRule?: boolean;
      /** What Claude Code suggests to allow, where it isn't the whole tool or the command. */
      ruleContent?: string;
      /** Called by a subagent. */
      inSubagent?: boolean;
    }
  /** One of Loom's own tools: the Session was given it, and it runs. */
  | { kind: "loom-tool"; tool: string; input: Record<string, unknown> }
  | { kind: "question"; question: string; header: string; options: string[] }
  /** Says "You chose <answer>." for the last question's answer. */
  | { kind: "say-answer" }
  /** Says the instructions that came with Loom's tools, or what it is told of that one. */
  | { kind: "say-told"; tool?: string }
  /** Says what the person wants of every chat, by `instructedTo`. */
  | { kind: "say-instructed" }
  /** Says how much it was told to reason, by `reasonsAt`. */
  | { kind: "say-reasoning" }
  /** Streams "1 2 3 …" until the turn is stopped. */
  | { kind: "stream-until-stopped" }
  | { kind: "fail"; error: string };

export const fakeFailure = "The fake model is unavailable.";

/**
 * What the fake agents hear of a message with images or files: its words, then how
 * many images came with it ("look [1 image]") and what is in each file ("look
 * [notes.txt: Buy milk]"), which the echo repeats.
 */
export function heard(text: string, images: number, files: readonly string[] = []): string {
  return [
    text,
    ...(images === 0 ? [] : [`[${images} image${images === 1 ? "" : "s"}]`]),
    ...files.map((file) => `[${file}]`),
  ].join(" ");
}

/** What the fake agents say of how much they were told to reason; null for nothing told. */
export const reasonsAt = (level: string | null): string => `Reasoning: ${level ?? "default"}.`;

/** What the fake agents say of the instructions they started with. */
export const instructedTo = (instructions: string | undefined): string =>
  `Instructed: ${instructions || "nothing"}`;

export function fakeTurn(message: string): FakeStep[] {
  const spoken = withoutMentions(message);
  if (spoken !== message && spoken !== "") return fakeTurn(spoken);
  const word = message.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  switch (word) {
    case "approve":
      return [
        {
          kind: "tool",
          name: "Write",
          input: { file_path: "notes.txt", content: "hello\n" },
          output: "File created successfully at: notes.txt",
          needsApproval: true,
        },
        { kind: "say", text: "Done." },
      ];
    case "write": {
      const [, file = "notes.txt", ...words] = message.trim().split(/\s+/);
      return [
        {
          kind: "tool",
          name: "Write",
          input: { file_path: file, content: `${words.join(" ")}\n` },
          output: `File created successfully at: ${file}`,
          needsApproval: true,
        },
        { kind: "say", text: `Wrote ${file}.` },
      ];
    }
    case "edit":
      return [
        {
          kind: "tool",
          name: "Edit",
          input: { file_path: "README.md", old_string: "Hello", new_string: "Hello, Loom" },
          output: "The file README.md has been updated.",
          needsApproval: true,
        },
        { kind: "say", text: "Edited." },
      ];
    case "shell": {
      const command = message.trim().slice(word.length).trim();
      return [
        {
          kind: "tool",
          name: "Bash",
          input: { command },
          output: "ok",
          needsApproval: true,
          ...(command.includes("$(") ? { suggestsNoRule: true } : {}),
        },
        { kind: "say", text: "Ran it." },
      ];
    }
    case "visit": {
      const url = message.trim().split(/\s+/)[1] ?? "https://example.com/";
      const host = URL.parse(url)?.hostname;
      return [
        {
          kind: "tool",
          name: "WebFetch",
          input: { url, prompt: "What does it say?" },
          output: "It says hello.",
          needsApproval: true,
          ...(host ? { ruleContent: `domain:${host}` } : {}),
        },
        { kind: "say", text: "Read it." },
      ];
    }
    case "search":
      return [
        {
          kind: "tool",
          name: "WebSearch",
          input: { query: message.trim().slice(word.length).trim() },
          output: "Nothing came up.",
          needsApproval: true,
        },
        { kind: "say", text: "Looked it up." },
      ];
    case "agent":
      return [
        {
          kind: "tool",
          name: "Agent",
          input: { description: "Look around", prompt: message },
          output: "The subagent is done.",
          needsApproval: false,
        },
        { kind: "say", text: "Asked it." },
      ];
    case "skill":
      return fakeTurn(message.trim().slice(word.length).trim()).map((step) =>
        step.kind === "tool" ? { ...step, inSubagent: true } : step,
      );
    case "mcp":
      return [
        {
          kind: "tool",
          name: "mcp__notes__add",
          input: { text: "Buy milk" },
          output: "Added.",
          needsApproval: true,
        },
        { kind: "say", text: "Noted." },
      ];
    case "loom":
      return [
        ...message.split("\n").flatMap((line): FakeStep[] => {
          const [, tool, input] = /^\s*loom\s+(\S+)\s*(.*)$/i.exec(line) ?? [];
          if (tool === undefined) return fakeTurn(line).filter(({ kind }) => kind === "tool");
          return [
            {
              kind: "loom-tool",
              tool,
              input: JSON.parse(input || "{}") as Record<string, unknown>,
            },
          ];
        }),
        { kind: "say", text: "Looked." },
      ];
    case "told": {
      const tool = message.trim().slice(word.length).trim();
      return [{ kind: "say-told", ...(tool ? { tool } : {}) }];
    }
    case "instructed":
      return [{ kind: "say-instructed" }];
    case "reasoning":
      return [{ kind: "say-reasoning" }];
    case "ask":
      return [
        {
          kind: "question",
          question: "Which fruit do you prefer?",
          header: "Fruit",
          options: ["Apple", "Pear"],
        },
        { kind: "say-answer" },
      ];
    case "hang":
      return [{ kind: "stream-until-stopped" }];
    case "fail":
      return [{ kind: "fail", error: fakeFailure }];
    case "draft":
      return [{ kind: "say", text: `Change ${listed(diffFiles(message))}` }];
    case "sum": {
      const files = diffFiles(message);
      if (files.includes("fail.txt")) return [{ kind: "fail", error: fakeFailure }];
      if (files.includes("hang.txt")) return [{ kind: "stream-until-stopped" }];
      return [{ kind: "say", text: `It changed ${listed(files)}.` }];
    }
    case "fill": {
      if (message.includes("failing")) return [{ kind: "fail", error: fakeFailure }];
      if (message.includes("hanging")) return [{ kind: "stream-until-stopped" }];
      const answers = [...message.matchAll(/^- (\d+): (.*)$/gm)].map(
        ([, nth, asked]) => [nth, /\bsay (\S+)/.exec(asked!)?.[1] ?? null] as const,
      );
      return [{ kind: "say", text: JSON.stringify(Object.fromEntries(answers)) }];
    }
    default:
      return [{ kind: "say", text: `You said: ${message}` }];
  }
}

/** A change of one stretch of a file, with up to three lines around it, as an edit's result reports it. */
export interface FakeHunk {
  oldStart: number;
  newStart: number;
  oldLines: string[];
  newLines: string[];
}

/** What replacing the first `before` in `text` with `after` changes; null when it isn't there. */
export function fakeHunk(text: string, before: string, after: string): FakeHunk | null {
  const at = text.indexOf(before);
  if (at === -1) return null;
  const lines = text.replace(/\n$/, "").split("\n");
  const first = text.slice(0, at).split("\n").length - 1;
  const last = first + before.replace(/\n$/, "").split("\n").length - 1;
  const start = Math.max(0, first - 3);
  const changed = lines
    .slice(first, last + 1)
    .join("\n")
    .replace(before, after);
  const above = lines.slice(start, first);
  const below = lines.slice(last + 1, last + 4);
  return {
    oldStart: start + 1,
    newStart: start + 1,
    oldLines: [...above, ...lines.slice(first, last + 1), ...below],
    newLines: [...above, ...changed.split("\n"), ...below],
  };
}

/** The message after its leading `@` mention lines and the blank lines among them. */
function withoutMentions(message: string): string {
  const lines = message.split("\n");
  let at = 0;
  while (at < lines.length && (lines[at]!.startsWith("@") || lines[at]!.trim() === "")) at += 1;
  return lines.slice(at).join("\n");
}

/** The files a unified diff names in its `diff --git a/<path> b/<path>` lines. */
function diffFiles(diff: string): string[] {
  return [...diff.matchAll(/^diff --git a\/(\S+) b\//gm)].map((match) => match[1]!);
}

/** "a", "a and b", "a, b and c". */
function listed(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "nothing";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Splits text the way a model streams it: a few characters at a time. */
export function chunks(text: string, size = 4): string[] {
  const parts: string[] = [];
  for (let at = 0; at < text.length; at += size) parts.push(text.slice(at, at + size));
  return parts;
}
