import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { watcherBindingPath, type WatcherEvent } from "./native-watcher.ts";
import { WatcherHost } from "./watcher-host.ts";

vi.setConfig({ testTimeout: 30_000 });

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "loom-watcher-host-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** A folder, and what a watch of it told. */
function folder(name: string) {
  const path = join(root, name);
  mkdirSync(path);
  const told: (WatcherEvent | string)[] = [];
  return {
    path,
    told,
    callback: (error: Error | null, events: WatcherEvent[]) =>
      void told.push(...(error ? [error.message] : events)),
    write: (file: string) => writeFileSync(join(path, file), "words\n"),
  };
}

test("each watch is told of its own folder until it ends, and a folder can go then", async () => {
  const host = new WatcherHost(watcherBindingPath());
  const [one, two] = [folder("one"), folder("two")];
  mkdirSync(join(one.path, "ignored"));
  const options = { ignorePaths: [join(one.path, "ignored")] };
  await Promise.all([
    host.subscribe(one.path, one.callback, options),
    host.subscribe(two.path, two.callback, {}),
  ]);
  one.write("ignored/a.txt");
  one.write("b.txt");
  await vi.waitFor(() =>
    expect(one.told).toContainEqual({ type: "create", path: join(one.path, "b.txt") }),
  );
  expect(JSON.stringify(one.told)).not.toContain("a.txt");
  expect(two.told).toEqual([]);

  await host.unsubscribe(one.path, one.callback);
  const before = one.told.length;
  one.write("c.txt");
  two.write("d.txt");
  await vi.waitFor(() =>
    expect(two.told).toContainEqual({ type: "create", path: join(two.path, "d.txt") }),
  );
  expect(one.told).toHaveLength(before);

  await host.unsubscribe(two.path, two.callback);
  rmSync(two.path, { recursive: true });
  // And it watches anew.
  await host.subscribe(one.path, one.callback, options);
  one.write("e.txt");
  await vi.waitFor(() =>
    expect(one.told).toContainEqual({ type: "create", path: join(one.path, "e.txt") }),
  );
  await host.unsubscribe(one.path, one.callback);
});

test("a folder that can't be watched says so, and keeps no other from being watched", async () => {
  const host = new WatcherHost(watcherBindingPath());
  const one = folder("one");
  const [gone, watched] = await Promise.allSettled([
    host.subscribe(join(root, "gone"), one.callback, {}),
    host.subscribe(one.path, one.callback, {}),
  ]);
  expect([gone.status, watched.status]).toEqual(["rejected", "fulfilled"]);
  await host.unsubscribe(one.path, one.callback);
});

test("a process that can't watch at all is told as an error, not a crash", async () => {
  const host = new WatcherHost(join(root, "no-binding.node"));
  const one = folder("one");
  await expect(host.subscribe(one.path, one.callback, {})).rejects.toThrow(/process ended/);
  expect(one.told).toEqual([expect.stringMatching(/process ended/)]);
});
