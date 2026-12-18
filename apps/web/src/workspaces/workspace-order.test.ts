import type { Workspace } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { moveId, orderWorkspaces, placeId } from "./workspace-order.ts";

function workspace(id: string, createdAt: number, state: Workspace["state"] = "open"): Workspace {
  return {
    id,
    projectId: "loom",
    title: id,
    state,
    worktree: null,
    sessionId: null,
    setup: null,
    check: null,
    landing: null,
    source: null,
    lastError: null,
    createdAt,
    updatedAt: createdAt,
  };
}

describe("orderWorkspaces", () => {
  test("with no order, the newest is first", () => {
    const { live } = orderWorkspaces([workspace("a", 1), workspace("b", 2), workspace("c", 3)]);
    expect(live.map((each) => each.id)).toEqual(["c", "b", "a"]);
  });

  test("the person's order holds, and a new Workspace goes on top", () => {
    const { live } = orderWorkspaces(
      [workspace("a", 1), workspace("b", 2), workspace("new", 9)],
      ["a", "b"],
    );
    expect(live.map((each) => each.id)).toEqual(["new", "a", "b"]);
  });

  test("ids of Workspaces that are gone are skipped", () => {
    const { live } = orderWorkspaces([workspace("a", 1)], ["gone", "a"]);
    expect(live.map((each) => each.id)).toEqual(["a"]);
  });

  test("closed Workspaces leave the order for the Closed group, latest first", () => {
    const landed = { ...workspace("landed", 1, "closed"), updatedAt: 5 };
    const failed = { ...workspace("failed", 2, "failed"), updatedAt: 3 };
    const { live, closed } = orderWorkspaces([workspace("a", 1), failed, landed], ["landed", "a"]);
    expect(live.map((each) => each.id)).toEqual(["a"]);
    expect(closed.map((each) => each.id)).toEqual(["landed", "failed"]);
  });
});

describe("moveId", () => {
  test("swaps with the neighbour, and stays put at either end", () => {
    expect(moveId(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveId(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
    expect(moveId(["a", "b"], "a", -1)).toEqual(["a", "b"]);
    expect(moveId(["a", "b"], "b", 1)).toEqual(["a", "b"]);
  });
});

describe("placeId", () => {
  test("drops before or after the target", () => {
    expect(placeId(["a", "b", "c"], "c", "a", "before")).toEqual(["c", "a", "b"]);
    expect(placeId(["a", "b", "c"], "a", "c", "after")).toEqual(["b", "c", "a"]);
    expect(placeId(["a", "b", "c"], "a", "b", "after")).toEqual(["b", "a", "c"]);
  });

  test("a drop on itself or an unknown id changes nothing", () => {
    expect(placeId(["a", "b"], "a", "a", "after")).toEqual(["a", "b"]);
    expect(placeId(["a", "b"], "x", "a", "before")).toEqual(["a", "b"]);
  });
});
