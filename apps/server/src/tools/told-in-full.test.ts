// What Claude Code tells its model of Loom's tools: all of it has to arrive, and every chat
// pays for it, one that only writes code too.

import { loomGuides, loomToolInputs, toolSet, type Session } from "@loom/contract";
import { expect, test } from "vitest";
import { inputAsTold, inputInWords } from "../agents/told-input.ts";
import { guideTo } from "./guides.ts";
import { KnownPages } from "./known-pages.ts";
import { loomTools, type LoomToolsOptions } from "./loom-tools.ts";

/** Claude Code cuts what is longer, without a word (tried on CLI 2.1.358). */
const longestTold = 4096;

const id = "9a000000-0000-4000-8000-000000000001";
/** The tools of a chat, with as much about them as a description or an instruction needs. */
const toolsOf = (chat: Partial<Session>) =>
  loomTools(id, {
    session: () => ({
      id,
      projectId: "a-project-with-a-long-name",
      toolSet: "everything",
      ...chat,
    }),
    known: new KnownPages(),
    photos: {},
    pictures: {},
  } as unknown as LoomToolsOptions);

const chats: [string, Partial<Session>][] = [
  ...toolSet.options.map((set): [string, Partial<Session>] => [
    set,
    { toolSet: set, ...(set === "pages" ? { projectId: null } : {}) },
  ]),
  ["a Workspace", { workspaceId: id }],
];

test.each(chats)("nothing that a chat with %s is told is cut off", (_name, chat) => {
  const { instructions, tools } = toolsOf(chat);
  const tooLong = [["instructions", instructions], ...tools.map((t) => [t.name, t.description])]
    .filter(([, words]) => words!.length > longestTold)
    .map(([name, words]) => `${name}: ${words!.length}`);
  expect(tooLong).toEqual([]);
});

test("what every chat pays for from its start stays small", () => {
  const { instructions, tools } = toolsOf({});
  const told = tools.map((tool) => tool.description + JSON.stringify(inputAsTold(tool.input)));
  // About four letters are a token. What needs more room belongs in a guide.
  expect([instructions, ...told].join("").length).toBeLessThan(45_000);
});

test("each guide is named where it is needed, and says what is left out there", () => {
  const { tools } = toolsOf({});
  const told = JSON.stringify(tools.map((tool) => [tool.description, inputAsTold(tool.input)]));
  for (const guide of loomGuides) {
    expect(told).toContain(`the guide “${guide}”`);
    expect(guideTo(guide).length).toBeGreaterThan(500);
  }
  expect(guideTo("text")).toContain("<columns>");
  expect(guideTo("views")).toContain("- layout (");
  expect(guideTo("properties")).toContain("- setToToday (");
  expect(guideTo("style")).toContain("- looks (");
  expect(guideTo("templates")).toContain("- weekdays (");
  expect(guideTo("custom-blocks")).toContain("loom.onRows(");
});

test("a part that is left to a guide is told by the names of what it takes", () => {
  const { properties } = inputAsTold(loomToolInputs.change_database) as {
    properties: Record<string, { items: { description: string; type: string } }>;
  };
  expect(properties["views"]!.items).toEqual({
    type: "object",
    description: expect.stringMatching(/^Takes view, name, layout, .*the guide “views”/),
  });
});

test("an input in words has each part once, with what it may be", () => {
  const lines = inputInWords(loomToolInputs.find).split("\n");
  expect(lines[0]).toMatch(/^- words \(string\): Words to look for/);
  expect(lines).toContainEqual(expect.stringMatching(/^ {2}- property \(string, needed\): /));
  const filters = guideTo("views").split("\n");
  expect(filters).toContainEqual(expect.stringMatching(/^ +- or, in place of these:$/));
});
