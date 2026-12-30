import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { FileChange } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { watchCheckout } from "./checkout-watcher.ts";
import type { WatcherBinding, WatcherEvent } from "./native-watcher.ts";

vi.setConfig({ testTimeout: 30_000 });

let repo: string;
beforeEach(async () => {
  repo = await makeRepo("watched");
});
afterEach(() => rmSync(dirname(repo), { recursive: true, force: true }));

test("a file in a new folder is new, also when the platform tells only that it was written", async () => {
  let tell: ((events: WatcherEvent[]) => void) | undefined;
  const binding: WatcherBinding = {
    subscribe: async (_dir, callback) => void (tell = (events) => callback(null, events)),
    unsubscribe: async () => {},
  };
  const told: FileChange[] = [];
  const watch = watchCheckout(repo, (changes) => told.push(...changes), undefined, undefined, {
    binding,
  });
  await watch.ready;
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "src", "new.ts"), "words\n");
  // The folder was watched only once the file was there already.
  tell!([
    { type: "create", path: join(repo, "src") },
    { type: "update", path: join(repo, "src", "new.ts") },
  ]);
  await vi.waitFor(() => expect(told).toEqual([{ kind: "created", path: "src/new.ts" }]));
  await watch.close();
});
