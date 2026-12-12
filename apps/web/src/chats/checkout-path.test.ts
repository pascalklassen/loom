import { expect, test } from "vitest";
import { checkoutRelative } from "./checkout-path.ts";

test("a path inside the checkout becomes relative to it, with forward slashes", () => {
  expect(
    checkoutRelative("D:\\worktrees\\loom\\tidy", "D:\\worktrees\\loom\\tidy\\src\\app.ts"),
  ).toBe("src/app.ts");
  expect(checkoutRelative("/home/me/loom", "/home/me/loom/README.md")).toBe("README.md");
  expect(checkoutRelative("/home/me/loom/", "/home/me/loom/docs/a.md")).toBe("docs/a.md");
});

test("Windows paths compare without case, as the file system does", () => {
  expect(checkoutRelative("D:\\Worktrees\\Loom", "d:/worktrees/loom/src/App.ts")).toBe(
    "src/App.ts",
  );
});

test("a relative path is already the checkout's", () => {
  expect(checkoutRelative("/home/me/loom", "README.md")).toBe("README.md");
  expect(checkoutRelative("/home/me/loom", "./src\\app.ts")).toBe("src/app.ts");
});

test("a path outside the checkout, or the checkout itself, has no tab", () => {
  expect(checkoutRelative("/home/me/loom", "/home/me/loomy/a.ts")).toBeUndefined();
  expect(checkoutRelative("/home/me/loom", "/etc/hosts")).toBeUndefined();
  expect(checkoutRelative("/home/me/loom", "/home/me/loom")).toBeUndefined();
  expect(checkoutRelative("/home/me/loom", "../secrets.txt")).toBeUndefined();
  expect(checkoutRelative("/home/me/loom", "src/../../x")).toBeUndefined();
  expect(checkoutRelative("D:\\loom", "C:\\loom\\a.ts")).toBeUndefined();
});
