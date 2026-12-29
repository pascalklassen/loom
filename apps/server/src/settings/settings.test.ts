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
  const after = store.update({ appearance: "dark", theme: "github" });
  expect(after).toEqual({
    ...defaultSettings,
    appearance: "dark",
    theme: "github",
    keybindings: { "palette.toggle": ["Mod+P"] },
  });

  stores.close();
  stores = openStores(dataDir);
  expect(new SettingsStore(stores.db).read()).toEqual(after);
});

test("favourites keep the order they were added in, and one of a kind this build doesn't know", () => {
  const favourites = ["project:loom", "chat:5a3c1f0e-8d2b-4c6a-9e71-2b4d6f8a0c11", "page:later"];
  expect(new SettingsStore(stores.db).update({ favourites }).favourites).toEqual(favourites);
  expect(new SettingsStore(stores.db).read().favourites).toEqual(favourites);
});

test("a favourite is added or taken away by itself, and once", () => {
  const store = new SettingsStore(stores.db);
  store.setFavourite({ key: "project:loom", is: true });
  store.setFavourite({ key: "page:plan", is: true });
  store.setFavourite({ key: "project:loom", is: true });
  expect(store.read().favourites).toEqual(["project:loom", "page:plan"]);
  store.setFavourite({ key: "project:loom", is: false });
  store.setFavourite({ key: "project:gone", is: false });
  expect(store.read().favourites).toEqual(["page:plan"]);
});

test("a stored value this build can't read counts as the default, and unknown keys are ignored", () => {
  stores.db.write((tx) => {
    tx.run("INSERT INTO settings (key, value) VALUES ('appearance', '\"mono\"')");
    tx.run("INSERT INTO settings (key, value) VALUES ('projectOrder', 'not json')");
    tx.run("INSERT INTO settings (key, value) VALUES ('fromTheFuture', '1')");
  });
  expect(new SettingsStore(stores.db).read()).toEqual(defaultSettings);
});

test("followers get a snapshot, then each change as a patch", async () => {
  const store = new SettingsStore(stores.db);
  const events = store.live.follow(undefined);
  expect((await events.next()).value).toMatchObject({ type: "snapshot", data: defaultSettings });
  store.update({ appearance: "light" });
  expect((await events.next()).value).toMatchObject({
    type: "delta",
    seq: 1,
    data: { appearance: "light" },
  });
  await events.return();
});
