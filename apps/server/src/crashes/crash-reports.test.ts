// One issue for each crash, filed with the person's `gh`, against a stand-in for it.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CrashReport } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { buildAt, type Build } from "./build.ts";
import { CrashReports } from "./crash-reports.ts";

let dir: string;
let statePath: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-crashes-"));
  statePath = join(dir, "github.json");
  github({});
  process.env.LOOM_FAKE_GH = fileURLToPath(new URL("../testing/fake-gh.ts", import.meta.url));
  process.env.LOOM_FAKE_GH_STATE = statePath;
});
afterEach(() => {
  delete process.env.LOOM_FAKE_GH;
  delete process.env.LOOM_FAKE_GH_STATE;
  rmSync(dir, { recursive: true, force: true });
});

const github = (state: object) => writeFileSync(statePath, JSON.stringify({ prs: [], ...state }));
const issuesThere = () =>
  (JSON.parse(readFileSync(statePath, "utf8")) as { issues?: Record<string, unknown>[] }).issues ??
  [];

const day = (date: number) => Date.UTC(2026, 11, date);
const from = (at: number) => () =>
  Promise.resolve<Build>({ is: "known", name: "commit dea3af4", at });
const crash: CrashReport = {
  name: "TypeError",
  message: "rested is null",
  stack: "    at FileCard (http://localhost:5173/src/pages/file-card.tsx:57:3)",
  components: "",
  route: "/pages/$pageId/",
  asked: [],
  window: "browser",
  insisted: false,
};
const url = (number: number) => `https://github.invalid/loom/shop/issues/${number}`;

test("a crash gets one issue, however often and in however many windows it comes", async () => {
  const reports = new CrashReports(from(day(20)));
  const both = await Promise.all([reports.report(crash), reports.report(crash)]);
  expect(both).toEqual([
    { state: "filed", number: 1, url: url(1) },
    { state: "known", number: 1, url: url(1) },
  ]);
  // Another start of Loom finds it on GitHub.
  expect(await new CrashReports(from(day(21))).report(crash)).toMatchObject({
    state: "known",
    number: 1,
  });
  expect(issuesThere()).toMatchObject([
    { title: "Crash on /pages/$pageId/: rested is null", labels: ["bug", "needs-triage"] },
  ]);
});

test("one that was closed is filed again only by a newer Loom, and not if it won't be fixed", async () => {
  await new CrashReports(from(day(20))).report(crash);
  const [issue] = issuesThere();
  const closed = { ...issue, state: "closed", closed_at: new Date(day(22)).toISOString() };
  github({ issues: [{ ...closed, state_reason: "completed" }] });
  expect(await new CrashReports(from(day(21))).report(crash)).toMatchObject({ state: "closed" });
  expect(await new CrashReports(from(day(23))).report(crash)).toMatchObject({
    state: "filed",
    number: 2,
  });
  expect(issuesThere()[1]!["body"]).toContain("It happened before, in #1, which is closed.");
  github({ issues: [{ ...closed, state_reason: "not_planned" }] });
  expect(await new CrashReports(from(day(23))).report(crash)).toMatchObject({ state: "closed" });
});

test("a Loom with changes of its own files nothing until the person asks", async () => {
  const reports = new CrashReports(async () => ({ is: "changed", name: "commit abc1234" }));
  expect(await reports.report(crash)).toEqual({ state: "held", why: "changed" });
  expect(await new CrashReports().report(crash)).toEqual({ state: "held", why: "unknown" });
  expect(issuesThere()).toEqual([]);
  expect(await reports.report({ ...crash, insisted: true })).toMatchObject({ state: "filed" });
  expect(issuesThere()[0]!["body"]).toContain("commit abc1234, with changes of its own");
});

test("a failure says why, and the next try goes through", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const reports = new CrashReports(from(day(20)));
  github({ failWith: "To get started with GitHub CLI, please run:  gh auth login" });
  expect(await reports.report(crash)).toEqual({ state: "failed", why: "signed-out" });
  github({ failWith: "error connecting to api.github.com" });
  expect(await reports.report(crash)).toEqual({ state: "failed", why: "unreachable" });
  github({});
  expect(await reports.report(crash)).toMatchObject({ state: "filed", number: 1 });
});

test("a checkout counts as known while all of it is on GitHub's dev", async () => {
  const entry = join(dir, "loom", "apps", "server", "dist");
  const root = join(dir, "loom");
  expect(await buildAt(entry)).toEqual({ is: "unknown" });
  const git = (...args: string[]) =>
    runGit(["-c", "user.name=Ada", "-c", "user.email=ada@loom.invalid", ...args], {
      cwd: root,
      kind: "write",
    });
  await runGit(["init", "-q", root], { cwd: dir, kind: "write" });
  writeFileSync(join(root, "a.ts"), "1\n");
  await git("add", ".");
  await git("commit", "-qm", "One");
  expect(await buildAt(entry)).toMatchObject({ is: "changed" });
  await git("update-ref", "refs/remotes/origin/dev", "HEAD");
  expect(await buildAt(entry)).toMatchObject({
    is: "known",
    name: expect.stringMatching(/^commit [\da-f]+$/),
  });
  writeFileSync(join(root, "a.ts"), "2\n");
  expect(await buildAt(entry)).toMatchObject({ is: "changed" });
});

test("an installed Loom knows its version", async () => {
  writeFileSync(
    join(dir, "release.json"),
    JSON.stringify({ version: "1.2.3", builtAt: "2026-12-20T00:00:00.000Z" }),
  );
  expect(await buildAt(dir)).toEqual({ is: "known", name: "Loom 1.2.3", at: day(20) });
});
