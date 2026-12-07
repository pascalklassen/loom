import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { defaultSettings } from "@loom/contract";
import { openStores, type Stores } from "../db/stores.ts";
import { SettingsStore } from "./settings.ts";

let dataDir: string;
let stores: Stores;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-settings-"));
  stores = openStores(dataDir);
});
afterEach(() => {
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test("a new database reads as the defaults", () => {
  expect(new SettingsStore(stores.db).read()).toEqual(defaultSettings);
});

test("an update is stored, survives reopening, and leaves other settings alone", () => {
  const store = new SettingsStore(stores.db);
  store.update({ keybindings: { "palette.toggle": ["Mod+P"] } });
  const after = store.update({ theme: "dark" });
  expect(after).toEqual({
    ...defaultSettings,
    theme: "dark",
    keybindings: { "palette.toggle": ["Mod+P"] },
  });

  stores.close();
  stores = openStores(dataDir);
  expect(new SettingsStore(stores.db).read()).toEqual(after);
});

test("a stored value this build can't read counts as the default, and unknown keys are ignored", () => {
  stores.db.write((tx) => {
    tx.run("INSERT INTO settings (key, value) VALUES ('theme', '\"sepia\"')");
    tx.run("INSERT INTO settings (key, value) VALUES ('projectOrder', 'not json')");
    tx.run("INSERT INTO settings (key, value) VALUES ('fromTheFuture', '1')");
  });
  expect(new SettingsStore(stores.db).read()).toEqual(defaultSettings);
});

test("followers get a snapshot, then each change as a patch", async () => {
  const store = new SettingsStore(stores.db);
  const events = store.live.follow(undefined);
  expect((await events.next()).value).toMatchObject({ type: "snapshot", data: defaultSettings });
  store.update({ theme: "light" });
  expect((await events.next()).value).toMatchObject({
    type: "delta",
    seq: 1,
    data: { theme: "light" },
  });
  await events.return();
});
