// @vitest-environment happy-dom
// File events applied to a checkout's queries (plan step 8.7): what the tree
// and the open files show after the watcher reports.

import type { CheckoutRef, FileContent } from "@loom/contract";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { applyFileChanges, refreshCheckout } from "./file-events.ts";
import { fileKey, fileTreeKey } from "./files-query.ts";

const checkout: CheckoutRef = { workspaceId: "6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f" };
const other: CheckoutRef = { projectId: "loom" };

const text = (path: string, content: string): FileContent => ({
  path,
  content,
  unshown: null,
  hash: "0".repeat(64),
});

function seeded() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(fileTreeKey(checkout), {
    paths: ["README.md", "src/app.ts", "src/audio/fade.ts", "src/audio/mix.ts"],
  });
  for (const path of ["README.md", "src/audio/fade.ts", "src/audio/mix.ts"]) {
    queryClient.setQueryData(fileKey(checkout, path), text(path, `${path} before`));
  }
  queryClient.setQueryData(fileTreeKey(other), { paths: ["README.md"] });
  queryClient.setQueryData(fileKey(other, "README.md"), text("README.md", "main checkout"));
  return queryClient;
}

const stale = (queryClient: QueryClient, ref: CheckoutRef, path: string) =>
  queryClient.getQueryState(fileKey(ref, path))?.isInvalidated;

test("a created file joins the tree in git's order, once", () => {
  const queryClient = seeded();
  applyFileChanges(queryClient, checkout, [
    { kind: "created", path: "src/Zed.ts" },
    { kind: "created", path: "src/audio/crossfade.ts" },
    { kind: "changed", path: "README.md" },
    { kind: "created", path: "README.md" },
  ]);
  expect(queryClient.getQueryData(fileTreeKey(checkout))?.paths).toEqual([
    "README.md",
    "src/Zed.ts",
    "src/app.ts",
    "src/audio/crossfade.ts",
    "src/audio/fade.ts",
    "src/audio/mix.ts",
  ]);
  expect(queryClient.getQueryData(fileTreeKey(other))?.paths).toEqual(["README.md"]);
});

test("a changed file is read again; other files and checkouts aren't", () => {
  const queryClient = seeded();
  applyFileChanges(queryClient, checkout, [{ kind: "changed", path: "README.md" }]);
  expect(stale(queryClient, checkout, "README.md")).toBe(true);
  expect(stale(queryClient, checkout, "src/audio/fade.ts")).toBe(false);
  expect(stale(queryClient, other, "README.md")).toBe(false);
});

test("a deleted file leaves the tree and reads as deleted, as does a deleted folder's", () => {
  const queryClient = seeded();
  applyFileChanges(queryClient, checkout, [
    { kind: "deleted", path: "README.md" },
    { kind: "deleted", path: "src/audio" },
  ]);
  expect(queryClient.getQueryData(fileTreeKey(checkout))?.paths).toEqual(["src/app.ts"]);
  for (const path of ["README.md", "src/audio/fade.ts", "src/audio/mix.ts"]) {
    expect(queryClient.getQueryData(fileKey(checkout, path))).toEqual({
      path,
      content: null,
      unshown: "deleted",
      hash: null,
    });
  }
  expect(queryClient.getQueryData(fileKey(other, "README.md"))?.content).toBe("main checkout");
});

test("a file deleted and then created again is read again", () => {
  const queryClient = seeded();
  applyFileChanges(queryClient, checkout, [{ kind: "deleted", path: "README.md" }]);
  applyFileChanges(queryClient, checkout, [{ kind: "created", path: "README.md" }]);
  expect(queryClient.getQueryData(fileTreeKey(checkout))?.paths).toContain("README.md");
  expect(stale(queryClient, checkout, "README.md")).toBe(true);
});

test("after a gap in the stream, the checkout's tree and files are read again", () => {
  const queryClient = seeded();
  refreshCheckout(queryClient, checkout);
  expect(queryClient.getQueryState(fileTreeKey(checkout))?.isInvalidated).toBe(true);
  expect(stale(queryClient, checkout, "src/audio/mix.ts")).toBe(true);
  expect(queryClient.getQueryState(fileTreeKey(other))?.isInvalidated).toBe(false);
  expect(stale(queryClient, other, "README.md")).toBe(false);
});

test("a file event during a read of the tree is kept: the tree is read again after it", async () => {
  const queryClient = new QueryClient();
  // The disk as the server reads it; the first read starts before notes.txt is written.
  let disk = ["README.md"];
  const pending: Array<() => void> = [];
  const observer = new QueryObserver(queryClient, {
    queryKey: fileTreeKey(checkout),
    queryFn: () => {
      const seen = [...disk];
      return new Promise<{ paths: string[] }>((resolve) =>
        pending.push(() => resolve({ paths: seen })),
      );
    },
  });
  const stop = observer.subscribe(() => {});
  disk = ["README.md", "notes.txt"];
  applyFileChanges(queryClient, checkout, [{ kind: "created", path: "notes.txt" }]);
  // Every read started so far answers, in order.
  for (let round = 0; round < 3; round += 1) {
    for (const answer of pending.splice(0)) answer();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(queryClient.getQueryData(fileTreeKey(checkout))?.paths).toContain("notes.txt");
  stop();
});

test("reading the checkout afresh during its first read reads it again after that read", async () => {
  const queryClient = new QueryClient();
  let disk = ["README.md"];
  const pending: Array<() => void> = [];
  const observer = new QueryObserver(queryClient, {
    queryKey: fileTreeKey(checkout),
    queryFn: () => {
      const seen = [...disk];
      return new Promise<{ paths: string[] }>((resolve) =>
        pending.push(() => resolve({ paths: seen })),
      );
    },
  });
  const stop = observer.subscribe(() => {});
  disk = ["README.md", "notes.txt"];
  // The watch came up: what changed before it is read afresh.
  refreshCheckout(queryClient, checkout);
  for (let round = 0; round < 3; round += 1) {
    for (const answer of pending.splice(0)) answer();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(queryClient.getQueryData(fileTreeKey(checkout))?.paths).toContain("notes.txt");
  stop();
});
