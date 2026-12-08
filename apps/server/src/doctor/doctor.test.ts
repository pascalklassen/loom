import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Project } from "@loom/contract";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  compareDotted,
  Doctor,
  parseClaudeAuth,
  parseDefenderStatus,
  parseGitVersion,
  parseLongPathsEnabled,
} from "./doctor.ts";
import { encodePowerShell } from "./host-command.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-doctor-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const project = (path: string): Project => ({
  id: "shop",
  name: "shop",
  path,
  baseBranch: "main",
  addedAt: 0,
  setupCommand: null,
  checkCommand: null,
});

function doctor(root: string, projects: Project[] = []) {
  return new Doctor({
    worktreeRoot: () => root,
    projects: () => projects,
    defenderExcludedRoot: () => null,
    recordDefenderExclusion: () => {},
  });
}

test("git versions are read and compared", () => {
  expect(parseGitVersion("git version 2.45.1.windows.1\n")).toBe("2.45.1");
  expect(compareDotted("2.45.1", "2.38.0")).toBeGreaterThan(0);
  expect(compareDotted("2.37.9", "2.38.0")).toBeLessThan(0);
});

test("the long paths registry value is read", () => {
  const on =
    "\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\FileSystem\r\n    LongPathsEnabled    REG_DWORD    0x1\r\n";
  expect(parseLongPathsEnabled(on)).toBe(true);
  expect(parseLongPathsEnabled(on.replace("0x1", "0x0"))).toBe(false);
  expect(parseLongPathsEnabled("")).toBe(false);
});

test("claude's sign-in is read without the account's details", () => {
  expect(parseClaudeAuth('{"loggedIn":true,"authMethod":"claude.ai","email":"a@b.c"}')).toEqual({
    loggedIn: true,
    method: "claude.ai",
  });
  expect(parseClaudeAuth('{"loggedIn":false}')).toEqual({ loggedIn: false, method: null });
  expect(parseClaudeAuth("not json")).toEqual({ loggedIn: false, method: null });
});

test("Defender's exclusions are read, or known to be hidden", () => {
  expect(parseDefenderStatus('{"on":true,"paths":["C:\\\\Users\\\\me\\\\loom"]}')).toEqual({
    realTimeOn: true,
    paths: ["C:\\Users\\me\\loom"],
  });
  expect(
    parseDefenderStatus('{"on":true,"paths":["N/A: Must be an administrator to view exclusions"]}'),
  ).toEqual({ realTimeOn: true, paths: null });
  expect(parseDefenderStatus("")).toBeNull();
});

test("PowerShell scripts are passed encoded as UTF-16LE", () => {
  expect(Buffer.from(encodePowerShell("Get-Date"), "base64").toString("utf16le")).toBe("Get-Date");
});

test("a Worktree root inside a Project fails, with a fix", async () => {
  const report = await doctor(join(dir, "shop", "worktrees"), [project(join(dir, "shop"))]).run();
  const root = report.checks.find((check) => check.id === "worktree-root")!;
  expect(root).toMatchObject({ status: "fail" });
  expect(root.detail).toContain("shop");
  expect(root.fix).toMatch(/outside every Project/);
});

test("a usable root passes, and is made if missing", async () => {
  const report = await doctor(join(dir, "loom", "worktrees")).run();
  expect(report.checks.find((check) => check.id === "worktree-root")).toMatchObject({
    status: "pass",
  });
});

test("every check reports pass, fail or skip, and every failure has a fix", async () => {
  const report = await doctor(join(dir, "worktrees")).run();
  expect(report.checks.map((check) => check.id)).toEqual([
    "claude",
    "claude-sign-in",
    "gh",
    "git",
    "long-paths",
    "worktree-root",
    "defender",
  ]);
  for (const check of report.checks) {
    expect(["pass", "fail", "skip"]).toContain(check.status);
    expect(check.detail).not.toBe("");
  }
  const failures = report.checks.filter((check) => check.status === "fail");
  expect(failures.filter((check) => !check.fix)).toEqual([]);
  // This machine has git 2.38 or newer, as the landing tests need.
  expect(report.checks.find((check) => check.id === "git")!.status).toBe("pass");
}, 60_000);
