// Every address Loom has handed out before keeps leading to the right place:
// a bookmark, a link someone sent, a notification still on a phone.

import { expect, test } from "vitest";
import { currentAddress } from "./old-addresses.ts";

const nowhere = {};
const project = { projectId: "loom" };
const workspace = { projectId: "loom", workspaceId: "w1" };

const cases: [string, Parameters<typeof currentAddress>, string][] = [
  // What the workbench showed over any place is a page now.
  ["the inbox panel", [nowhere, { panel: "inbox" }], "/inbox"],
  ["the inbox beside a Workspace", [workspace, { panel: "inbox" }], "/inbox"],
  ["Settings as a tab", [nowhere, { tab: "settings" }], "/settings"],
  ["Doctor as a tab at a place", [project, { tab: "doctor" }], "/settings#doctor"],
  // A notification's address, and a thread's tab.
  ["a Project's thread", [project, { thread: "s1" }], "/projects/loom/chats/s1"],
  [
    "a notification of a Workspace's thread",
    [workspace, { thread: "s1", panel: "agent" }],
    "/projects/loom/workspaces/w1/chats/s1",
  ],
  ["a thread's tab", [project, { tab: "thread:s1", thread: "s1" }], "/projects/loom/chats/s1"],
  [
    "a new thread's tab",
    [workspace, { tab: "thread:new" }],
    "/projects/loom/workspaces/w1/chats/new",
  ],
  [
    "a thread's tab with the inbox asked for beside it",
    [project, { tab: "thread:s1", panel: "inbox" }],
    "/inbox",
  ],
  // The place's own page.
  ["a Project's Overview", [project, { tab: "overview" }], "/projects/loom"],
  ["a phone's Agent panel", [workspace, { panel: "agent" }], "/projects/loom/workspaces/w1"],
  ["the Threads panel", [project, { panel: "threads" }], "/projects/loom"],
  ["the workspace tree on a phone", [nowhere, { panel: "workspaces" }], "/"],
  // The Workspace's page holds its whole change.
  ["Compare with base", [workspace, { tab: "compare" }], "/projects/loom/workspaces/w1"],
  // Files and changes open in Code.
  [
    "a file's tab",
    [workspace, { tab: "file:src/app.ts" }],
    "/projects/loom/workspaces/w1/code?tab=file%3Asrc%2Fapp.ts",
  ],
  [
    "a file's tab that a thread was open beside",
    [workspace, { tab: "file:src/app.ts", thread: "s1" }],
    "/projects/loom/workspaces/w1/code?tab=file%3Asrc%2Fapp.ts",
  ],
  ["the Files panel", [project, { panel: "files" }], "/projects/loom/code?panel=files"],
  [
    "the Changes panel over a diff",
    [workspace, { tab: "diff:a.ts", panel: "changes" }],
    "/projects/loom/workspaces/w1/code?tab=diff%3Aa.ts&panel=changes",
  ],
  // A file named without a place has nowhere to open.
  ["a file's tab nowhere", [nowhere, { tab: "file:src/app.ts" }], "/"],
];

test.each(cases)("%s", (_what, [place, search], address) => {
  expect(currentAddress(place, search)).toBe(address);
});

test("an address without any of it is a place's own, and stays", () => {
  expect(currentAddress(nowhere, {})).toBeNull();
  expect(currentAddress(project, {})).toBeNull();
  expect(currentAddress(workspace, { tab: "nonsense", panel: "nothing" })).toBeNull();
});
