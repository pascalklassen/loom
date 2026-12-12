import type { GitStatus } from "@loom/contract";
import { expect, test } from "vitest";
import { GitStatusFeed } from "./git-status-feed.ts";

const clean: GitStatus = { staged: [], unstaged: [], conflicted: [] };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("settling drops a read a poke asked for, and waits for the one that runs", async () => {
  const log: string[] = [];
  let finish: (() => void) | undefined;
  const feed = new GitStatusFeed({
    read: async () => {
      log.push("read");
      await new Promise<void>((resolve) => (finish = resolve));
      log.push("read done");
      return clean;
    },
    publish: () => log.push("published"),
    debounceMs: 20,
  });

  const running = feed.now();
  feed.poke();
  let settled = false;
  const settling = feed.settle().then(() => (settled = true));
  await sleep(50);
  expect(settled).toBe(false);
  finish?.();
  await settling;
  await running;
  await sleep(50);
  expect(log).toEqual(["read", "read done", "published"]);
});
