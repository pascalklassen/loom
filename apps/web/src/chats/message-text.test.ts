import { expect, test } from "vitest";
import { markdownText, wordsOfRow } from "./message-text.ts";
import type { TranscriptRow } from "./transcript.ts";

const table: [what: string, text: string, reads: string[]][] = [
  ["signs within a word", "Die Wohnungs**über**gabe", ["Die Wohnungsübergabe"]],
  [
    "code and links",
    "Run `pnpm check` as [the guide](docs/a.md) says",
    ["Run pnpm check as the guide says"],
  ],
  ["a heading and a list", "## Next\n\n- one\n- *two*", ["Next", "one", "two"]],
  ["a block of code", "```ts\nconst a = 1;\nconst b = 2;\n```", ["const a = 1;", "const b = 2;"]],
  ["a table", "| Name | Age |\n|---|---|\n| Loom | 1 |", ["Name", "Age", "Loom", "1"]],
  ["marks of HTML", "a &amp; b", ["a & b"]],
  ["HTML itself", "Use <b>it</b>", ["Use <b>it</b>"]],
];

test.each(table)("%s reads as it is drawn", (_what, text, reads) => {
  expect(markdownText(text).split(/\n+/)).toEqual(reads);
});

const question: Extract<TranscriptRow, { kind: "waiting" }> = {
  kind: "waiting",
  id: "waiting:1",
  point: {
    kind: "question",
    id: "1",
    questions: [
      { question: "Which day?", header: "Day", multiSelect: false, options: [{ label: "Monday" }] },
    ],
  },
  withdrawn: null,
  answered: { answer: { kind: "answers", answers: { "Which day?": "Friday" } }, by: "browser" },
};

test("a chat's words are what the person and Claude wrote", () => {
  const rows: TranscriptRow[] = [
    { kind: "user", id: "a", text: "Not *Markdown*", images: ["plan.png"] },
    { kind: "text", id: "b", text: "It *is*", thinking: false, streaming: false },
    { kind: "tool", id: "c", name: "Bash", input: { command: "ls" } },
    question,
    { ...question, id: "waiting:2", answered: null },
    { kind: "notice", id: "d", level: "info", text: "Loom's own" },
  ];
  expect(rows.map((row) => wordsOfRow(row)?.text)).toEqual([
    "Not *Markdown*",
    "It is",
    undefined,
    "Which day?\nFriday. Answered in a browser.",
    undefined,
    undefined,
  ]);
});
