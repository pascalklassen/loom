import { EditorState } from "@tiptap/pm/state";
import { collab, sendableSteps } from "prosemirror-collab";
import { expect, test } from "vitest";
import { readPage } from "./format.ts";
import { receive } from "./receive.ts";

const beans = readPage({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "Beans" }] }],
});
const end = 6;

/** What one copy did at the end of the line: a line break, and letters one after the other. */
const did = (client: string, words: string): EditorState => {
  let state = EditorState.create({
    doc: beans,
    plugins: [collab({ version: 0, clientID: client })],
  });
  let at = end;
  for (const letter of words) {
    const { tr } = state;
    if (letter === "\n") tr.split(at);
    else tr.insertText(letter, at);
    state = state.apply(tr);
    at += letter === "\n" ? 2 : 1;
  }
  return state;
};
const onto = (ours: EditorState, theirs: EditorState): string[] => {
  const { steps } = sendableSteps(theirs)!;
  const names = steps.map(() => "theirs");
  return ours.apply(receive(ours, steps, names)).doc.children.map((line) => line.textContent);
};

test.each<[string, string, string[]]>([
  ["a line below and words at the end", " by the fence", ["Beans by the fence", "Peas"]],
  ["two lines below", "\nLeeks", ["Beans", "Peas", "Leeks"]],
])("%s, written at the same place, stay what they were", (_, words, lines) => {
  expect(onto(did("ours", words), did("theirs", "\nPeas"))).toEqual(lines);
});

test("whoever is heard first, words at the end of a line stay in it", () => {
  const [words, line] = [did("one", " by the fence"), did("two", "\nPeas")];
  expect(onto(words, line)).toEqual(onto(line, words));
});

test("words at the same place stand in the order they were heard", () => {
  expect(onto(did("ours", " and leeks"), did("theirs", " and peas"))).toEqual([
    "Beans and peas and leeks",
  ]);
});
