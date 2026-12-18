import type { Session, Workspace } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { workspaceDetail, workspaceStatus } from "./workspace-summary.ts";

const workspace: Workspace = {
  id: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f",
  projectId: "loom",
  title: "Make the checkout faster",
  state: "open",
  worktree: null,
  sessionId: "7b1e2d3c-4f5a-4b6c-8d9e-0f1a2b3c4d55",
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 1,
  updatedAt: 10,
};

const session = (state: Session["state"], updatedAt = 20): Session => ({
  id: "7b1e2d3c-4f5a-4b6c-8d9e-0f1a2b3c4d55",
  projectId: "loom",
  workspaceId: workspace.id,
  kind: "chat",
  title: "t",
  agent: "claude",
  state,
  permissionMode: "ask",
  lastTurn: null,
  createdAt: 0,
  updatedAt,
});

const run = (state: "running" | "passed" | "failed") => ({
  id: "0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d",
  kind: "check" as const,
  command: "pnpm check",
  state,
  exitCode: state === "failed" ? 1 : null,
  output: "",
  startedAt: 0,
  endedAt: null,
});

describe("workspaceStatus", () => {
  test("needing the person is a pill in the mark's colour", () => {
    expect(workspaceStatus(workspace, session("needs-you"))).toEqual({
      kind: "pill",
      text: "Needs you",
      tone: "mark",
    });
  });

  test("work under way is a spinner, named", () => {
    expect(workspaceStatus(workspace, session("working"))).toEqual({
      kind: "spinner",
      label: "Working",
    });
    expect(workspaceStatus({ ...workspace, state: "setting-up" })).toEqual({
      kind: "spinner",
      label: "Running setup",
    });
  });

  test("a failure is a destructive pill", () => {
    expect(workspaceStatus({ ...workspace, state: "setup-failed" })).toMatchObject({
      text: "Setup failed",
      tone: "destructive",
    });
    expect(workspaceStatus({ ...workspace, state: "close-failed" })).toMatchObject({
      text: "Close failed",
    });
  });

  test("otherwise, when it last moved: the Workspace or its Session, the later", () => {
    expect(workspaceStatus(workspace, session("idle", 20))).toEqual({ kind: "age", at: 20 });
    expect(workspaceStatus(workspace, session("idle", 5))).toEqual({ kind: "age", at: 10 });
  });
});

describe("workspaceDetail", () => {
  test("the state, the threads when more than one, and the Check", () => {
    expect(workspaceDetail({ ...workspace, check: run("failed") }, session("idle"), 3)).toBe(
      "Idle · 3 threads · Check failed",
    );
    expect(workspaceDetail(workspace, session("needs-you"), 1)).toBe("Waiting on you");
    expect(workspaceDetail(workspace, undefined, 0)).toBe("Starting");
  });

  test("a Workspace made from an issue or a PR leads with its number", () => {
    const source = {
      kind: "issue" as const,
      number: 12,
      title: "t",
      url: "https://github.com/a/b/issues/12",
    };
    expect(workspaceDetail({ ...workspace, source }, session("idle"), 1)).toBe("#12 · Idle");
  });

  test("an open Workspace with no Session has no agent, rather than one starting", () => {
    expect(workspaceDetail({ ...workspace, sessionId: null }, undefined, 0)).toBe("No agent");
  });

  test("setup's exit code, and how a closed Workspace ended", () => {
    const setup = { ...run("failed"), kind: "setup" as const, exitCode: 2 };
    expect(workspaceDetail({ ...workspace, state: "setup-failed", setup }, undefined, 0)).toBe(
      "Setup exited with 2",
    );
    const landing = {
      route: "pr" as const,
      commit: "abc",
      prUrl: null,
      checkOverride: null,
      at: 0,
      note: null,
    };
    expect(
      workspaceDetail(
        { ...workspace, state: "closed", landing, check: run("passed") },
        undefined,
        2,
      ),
    ).toBe("Landed through PR · 2 threads");
    expect(workspaceDetail({ ...workspace, state: "closed" }, undefined, 0)).toBe("Closed");
  });
});
