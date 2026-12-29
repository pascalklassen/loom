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
  toolSet: "everything",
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
  test("an agent that needs the person, or works, is a status of its own", () => {
    expect(workspaceStatus(workspace, session("needs-you"))).toEqual({
      kind: "status",
      status: "needs-you",
    });
    expect(workspaceStatus(workspace, session("working"))).toEqual({
      kind: "status",
      status: "working",
    });
  });

  test("a green Check makes a Workspace that can land ready", () => {
    const green = { ...workspace, check: run("passed") };
    const ready = { kind: "status", status: "ready" };
    expect(workspaceStatus(green, session("idle"))).toEqual(ready);
    expect(workspaceStatus({ ...green, sessionId: null })).toEqual(ready);
    // A new turn may change the files again.
    expect(workspaceStatus(green, session("working"))).toMatchObject({ status: "working" });
    // Its Session isn't loaded yet, so nobody knows whether it works.
    expect(workspaceStatus(green)).toMatchObject({ kind: "age" });
    expect(workspaceStatus({ ...green, state: "closed" })).toMatchObject({ kind: "age" });
    expect(workspaceStatus({ ...workspace, check: run("failed") }, session("idle"))).toMatchObject({
      kind: "age",
    });
  });

  test("without a change there is nothing to land, however green the Check is", () => {
    const green = { ...workspace, check: run("passed") };
    expect(workspaceStatus(green, session("idle"), { unchanged: true })).toEqual({
      kind: "age",
      at: 20,
    });
    expect(workspaceStatus(green, session("working"), { unchanged: true })).toMatchObject({
      status: "working",
    });
  });

  test("work on the Workspace itself is a spinner, named", () => {
    expect(workspaceStatus({ ...workspace, state: "setting-up" })).toEqual({
      kind: "spinner",
      label: "Running setup",
    });
  });

  test("a failure is named", () => {
    expect(workspaceStatus({ ...workspace, state: "setup-failed" })).toMatchObject({
      kind: "failure",
      text: "Setup failed",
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
  test("the state, the chats when more than one, and the Check", () => {
    expect(workspaceDetail({ ...workspace, check: run("failed") }, session("idle"), 3)).toBe(
      "Idle · 3 chats · Check failed",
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

  test("one started from a Page doesn't repeat its name, which its own title is from", () => {
    const source = { kind: "page" as const, pageId: "9a000000-0000-4000-8000-000000000001" };
    expect(workspaceDetail({ ...workspace, source }, session("idle"), 1)).toBe("Idle");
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
    ).toBe("Landed through PR · 2 chats");
    expect(workspaceDetail({ ...workspace, state: "closed" }, undefined, 0)).toBe("Closed");
  });
});
