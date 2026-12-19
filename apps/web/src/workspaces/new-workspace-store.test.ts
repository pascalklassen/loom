import type { WorkspaceState } from "@loom/contract";
import { expect, test } from "vitest";
import { pickedMessage, readiness } from "./new-workspace-store.ts";

const of = (state: WorkspaceState) => readiness({ state });

test("a Workspace is ready once open, and failed once it couldn't start or set up", () => {
  expect(of("creating")).toBeNull();
  expect(of("setting-up")).toBeNull();
  expect(of("open")).toBe("ready");
  expect(of("setup-failed")).toBe("failed");
  expect(of("failed")).toBe("failed");
});

test("an issue or a PR picked writes its number, title and URL as the first message; a branch writes none", () => {
  const url = "https://github.com/pascalklassen/loom/issues/12";
  expect(
    pickedMessage({
      kind: "source",
      source: { kind: "issue", number: 12, title: "Login fails on Safari", url },
      headBranch: null,
    }),
  ).toBe(`#12 Login fails on Safari\n${url}`);
  expect(pickedMessage({ kind: "branch", name: "login-rework" })).toBeNull();
});
