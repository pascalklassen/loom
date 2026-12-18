import type { WorkspaceState } from "@loom/contract";
import { expect, test } from "vitest";
import { readiness } from "./new-workspace-store.ts";

const of = (state: WorkspaceState) => readiness({ state });

test("a Workspace is ready once open, and failed once it couldn't start or set up", () => {
  expect(of("creating")).toBeNull();
  expect(of("setting-up")).toBeNull();
  expect(of("open")).toBe("ready");
  expect(of("setup-failed")).toBe("failed");
  expect(of("failed")).toBe("failed");
});
