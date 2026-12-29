import type { WorkspaceState } from "@loom/contract";
import { expect, test } from "vitest";
import { pickedMessage, pickedName, readiness } from "./new-workspace-store.ts";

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

test("a Page picked gives its title as the name, and a first message that doesn't name it", () => {
  const page = { id: "9a000000-0000-4000-8000-000000000001", title: "Greenhouse", icon: "🏡" };
  expect(pickedName({ kind: "page", page })).toBe("Greenhouse");
  expect(pickedMessage({ kind: "page", page })).toBe("Do what this Page describes.");
});

test("a Page's title that is longer than a name is cut at a word", () => {
  const title = "greenhouse ".repeat(30).trim();
  const name = pickedName({ kind: "page", page: { id: "p", title, icon: null } });
  expect(name.length).toBeLessThanOrEqual(200);
  expect(name).toMatch(/ greenhouse…$/);
});
