// The person's own themes over the wire: real files in the home folder of a
// real server, changed as editors change them, and what every client is told.

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { applyListDelta, followLive, type NewTheme, type OwnTheme } from "@loom/contract";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let home: string;
let themes: string;
let server: SpawnedServer | undefined;
const connections: WsClient[] = [];
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "loom-home-"));
  themes = join(home, "loom", "themes");
});
afterEach(async () => {
  for (const { close } of connections.splice(0)) close();
  await server?.stop();
  server = undefined;
  rmSync(home, { recursive: true, force: true });
});

/** Another open Loom: what it shows, and all it was ever told. */
async function openLoom() {
  server ??= await spawnServer(["--agent", "fake"], { home });
  const connection = await connectClient(server);
  connections.push(connection);
  const { client } = connection;
  let list: OwnTheme[] | undefined;
  const told: OwnTheme[] = [];
  void followLive<OwnTheme[], Parameters<typeof applyListDelta<OwnTheme>>[1]>(
    (resumeFrom, signal) =>
      (async function* () {
        yield* await client.theme.list(undefined, { lastEventId: resumeFrom, signal });
      })(),
    {
      snapshot: (all) => (list = all),
      delta: (delta) => {
        list = applyListDelta(list!, delta);
        if (delta.type === "upsert") told.push(delta.item);
      },
    },
  );
  const the = (id: string) => list?.find((theme) => theme.id === id);
  await vi.waitFor(() => expect(list).toBeDefined(), { timeout: 10_000 });
  return { client, the, ids: () => list!.map(({ id }) => id), told };
}

const save = (name: string, content: unknown) => {
  mkdirSync(themes, { recursive: true });
  writeFileSync(
    join(themes, name),
    typeof content === "string" ? content : JSON.stringify(content, null, 2),
  );
};
/** As most editors save: a new file beside the old one, moved over it. */
const saveByRename = (name: string, content: unknown) => {
  const other = join(themes, `.${name}.swp`);
  writeFileSync(other, JSON.stringify(content, null, 2));
  renameSync(other, join(themes, name));
};
const soon = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 20 });

const mine = { name: "Mine", roundness: 4, light: { page: "#f4ecd8", text: "#3b3228" } };

describe("New theme", () => {
  const values: NewTheme = {
    roundness: 0,
    density: "normal",
    fonts: { interface: "Inter", code: "JetBrains Mono", size: 14 },
    light: { page: "#ffffff", text: "#000000" },
    dark: { page: "#000000", text: "#ffffff", secondary: "#a0a0a0" },
  };

  test("writes a short file, says where it is, and every open Loom switches to it", async () => {
    const desk = await openLoom();
    const phone = await openLoom();
    const path = join(themes, "my-theme.json");
    const made = await desk.client.theme.create(values);
    expect(made).toMatchObject({ id: "my-theme.json", name: "My theme", path, broken: null });

    const written = JSON.parse(readFileSync(path, "utf8"));
    expect(written).toEqual({ $schema: "./theme.schema.json", name: "My theme", ...values });
    expect(JSON.parse(readFileSync(join(themes, written.$schema), "utf8"))).toMatchObject({
      properties: { light: { properties: { sidebar: { type: "string" } } } },
    });

    await soon(() => expect(phone.the("my-theme.json")).toEqual(made));
    const settings = (await phone.client.settings.get())[Symbol.asyncIterator]();
    expect((await settings.next()).value).toMatchObject({ data: { theme: "my-theme.json" } });
    await settings.return?.();
  });

  test("never writes over a file that is there", async () => {
    save("my-theme.json", mine);
    const { client, ids } = await openLoom();
    expect(await client.theme.create(values)).toMatchObject({
      id: "my-theme-2.json",
      name: "My theme 2",
    });
    expect(JSON.parse(readFileSync(join(themes, "my-theme.json"), "utf8"))).toEqual(mine);
    // The schema is no theme.
    await soon(() => expect(ids().toSorted()).toEqual(["my-theme-2.json", "my-theme.json"]));
  });

  test("takes values only", async () => {
    const { client } = await openLoom();
    const page = "url(https://example.com/a.png)";
    await expect(client.theme.create({ ...values, light: { page } })).rejects.toThrow(
      "Input validation failed",
    );
    expect(existsSync(themes)).toBe(false);
  });
});

describe("a save reaches every open Loom", () => {
  test("a file put into the folder, changed, and taken away", async () => {
    const desk = await openLoom();
    const phone = await openLoom();
    expect(existsSync(themes)).toBe(false);
    save("mine.json", mine);
    for (const loom of [desk, phone]) {
      await soon(() =>
        expect(loom.the("mine.json")).toEqual({
          id: "mine.json",
          name: "Mine",
          path: join(themes, "mine.json"),
          theme: mine,
          broken: null,
          problems: [],
        }),
      );
    }
    save("mine.json", { ...mine, roundness: 5 });
    for (const { the } of [desk, phone]) {
      await soon(() => expect(the("mine.json")?.theme?.roundness).toBe(5));
    }
    // One without a name goes by its file's.
    save("mine.json", { roundness: 6 });
    await soon(() => expect(desk.the("mine.json")?.name).toBe("mine"));
    rmSync(join(themes, "mine.json"));
    for (const { ids } of [desk, phone]) await soon(() => expect(ids()).toEqual([]));
  });

  test("whichever way an editor saves, nothing looks broken on the way", async () => {
    save("mine.json", mine);
    const { the, ids, told } = await openLoom();
    for (const roundness of [10, 11, 12]) {
      const next = { ...mine, roundness };
      saveByRename("mine.json", next);
      await soon(() => expect(the("mine.json")?.theme).toEqual(next));
    }
    for (const roundness of [13, 14, 15]) {
      const next = { ...mine, roundness };
      // Emptied, half written, then whole, with time for Loom to look in between.
      save("mine.json", "");
      await sleep(300);
      expect(ids()).toEqual(["mine.json"]);
      save("mine.json", JSON.stringify(next).slice(0, 40));
      await sleep(300);
      save("mine.json", next);
      await soon(() => expect(the("mine.json")?.theme).toEqual(next));
    }
    // Deleted, then written anew.
    rmSync(join(themes, "mine.json"));
    await sleep(300);
    save("mine.json", { ...mine, roundness: 16 });
    await soon(() => expect(the("mine.json")?.theme?.roundness).toBe(16));
    expect(told.filter(({ broken }) => broken)).toEqual([]);
    expect(told).toHaveLength(7);
  });

  test("two saves of the same length right after one another: the last one counts", async () => {
    save("mine.json", mine);
    const { the } = await openLoom();
    for (let round = 0; round < 10; round += 1) {
      const roundness = 1 + (round % 9);
      save("mine.json", { ...mine, roundness: 9 - (round % 9) });
      if (round % 2 === 0) await sleep(130);
      save("mine.json", { ...mine, roundness });
      await soon(() => expect(the("mine.json")?.theme?.roundness).toBe(roundness));
    }
  });
});

describe("when something is wrong", () => {
  test("a file that can't be read keeps the last version that worked, and is named with its line", async () => {
    save("mine.json", mine);
    const desk = await openLoom();
    const phone = await openLoom();
    save("mine.json", '{\n  "name": "Mine",\n  "roundness": 4\n  "density": "compact"\n}');
    for (const { the } of [desk, phone]) {
      await soon(() =>
        expect(the("mine.json")).toMatchObject({
          name: "Mine",
          theme: mine,
          broken: { line: 4, message: 'A comma is missing before `"density"`.' },
        }),
      );
    }
    // It stays so for a Loom that opens later, until it is fixed.
    const later = await openLoom();
    expect(later.the("mine.json")).toEqual(desk.the("mine.json"));
    save("mine.json", { ...mine, density: "compact" });
    for (const { the } of [desk, phone, later]) {
      await soon(() =>
        expect(the("mine.json")).toMatchObject({ broken: null, theme: { density: "compact" } }),
      );
    }
  });

  test("a wrong value and an unknown name fall back by themselves, and are named", async () => {
    save("mine.json", { ...mine, density: "tight", light: { ...mine.light, colour: "#fff" } });
    const desk = await openLoom();
    const phone = await openLoom();
    for (const { the } of [desk, phone]) {
      expect(the("mine.json")).toMatchObject({
        theme: mine,
        broken: null,
        problems: [
          { at: "light.colour", message: "Loom knows no value of this name." },
          { at: "density", message: "Use compact, normal or roomy." },
        ],
      });
    }
    save("mine.json", { ...mine, density: "compact" });
    for (const { the } of [desk, phone]) {
      await soon(() => expect(the("mine.json")?.problems).toEqual([]));
    }
  });

  test("broken when Loom starts, there is no version that worked, until the file is fixed", async () => {
    save("mine.json", mine);
    const dataDir = join(home, "data");
    server = await spawnServer(["--agent", "fake"], { home, dataDir });
    const before = await openLoom();
    await before.client.settings.update({ theme: "mine.json" });
    save("mine.json", "{");
    await soon(() => expect(before.the("mine.json")?.broken).toBeTruthy());
    for (const { close } of connections.splice(0)) close();
    await server.stop();

    server = await spawnServer(["--agent", "fake"], { home, dataDir });
    const { client, the } = await openLoom();
    expect(the("mine.json")).toMatchObject({ name: "mine", theme: null, broken: { line: 1 } });
    save("mine.json", mine);
    await soon(() => expect(the("mine.json")).toMatchObject({ theme: mine, broken: null }));
    // Still the theme that was picked.
    expect((await client.settings.update({})).theme).toBe("mine.json");
  });

  test("a file that is gone leaves the list and comes back with it", async () => {
    save("mine.json", mine);
    const desk = await openLoom();
    const phone = await openLoom();
    rmSync(join(home, "loom"), { recursive: true });
    for (const { ids } of [desk, phone]) await soon(() => expect(ids()).toEqual([]));
    save("mine.json", mine);
    for (const { the } of [desk, phone]) {
      await soon(() => expect(the("mine.json")?.theme).toEqual(mine));
    }
  });
});

describe("a file is data from outside", () => {
  test("only values come through, whatever is written", async () => {
    const hostile = {
      name: "Mine\u202e; } body { display: none",
      fonts: { page: 'Georgia"; } @import "https://example.com/a.css', code: "url(//example.com)" },
      light: {
        page: "url(https://example.com/a.png)",
        text: "#fff; --x: 1",
        link: "#123456 } * { all: unset",
        hover: "var(--link)",
      },
      dark: { "page; } html { x": "#000000", code: { keyword: "expression(alert(1))" } },
      css: "body { display: none }",
      ["__proto__x"]: 1,
    };
    save("mine.json", `${JSON.stringify(hostile).slice(0, -1)},"__proto__":{"roundness":3}}`);
    const { the } = await openLoom();
    const { name, theme, problems } = the("mine.json")!;
    expect(name).toBe("mine");
    expect(theme).toEqual({ fonts: {}, light: {}, dark: { code: {} } });
    expect(problems.map(({ at }) => at)).toEqual([
      "name",
      "fonts.page",
      "fonts.code",
      "light.page",
      "light.text",
      "light.link",
      "light.hover",
      "dark.page; } html { x",
      "dark.code.keyword",
      "css",
      "__proto__x",
      "__proto__",
    ]);
  });

  test("links, folders, pipes and huge files harm nothing, and no path outside is read", async () => {
    const outside = join(home, "outside.json");
    writeFileSync(outside, JSON.stringify({ name: "Outside" }));
    save("fine.json", mine);
    mkdirSync(join(themes, "folder.json"));
    save("huge.json", `{ "name": "${"a".repeat(80 * 1024 * 1024)}" }`);
    save("bytes.json", "\u0000\uffff");
    save("deep.json", "[".repeat(60_000));
    save("notes.txt", "{}");
    save("many.json", Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`v${i}`, i])));
    if (process.platform !== "win32") {
      symlinkSync(outside, join(themes, "link.json"));
      symlinkSync("link-to-itself.json", join(themes, "link-to-itself.json"));
      symlinkSync(home, join(themes, "home.json"));
      execFileSync("mkfifo", [join(themes, "pipe.json")]);
    }
    const { client, the, ids, told } = await openLoom();
    const links = ["home.json", "link-to-itself.json", "link.json"];
    expect(ids()).toEqual(
      [
        "bytes.json",
        "deep.json",
        "fine.json",
        "huge.json",
        "many.json",
        ...(process.platform === "win32" ? [] : links),
      ].toSorted(),
    );
    for (const id of ids().filter((each) => links.includes(each))) {
      expect(the(id)).toMatchObject({
        name: id.slice(0, -5),
        theme: null,
        broken: {
          line: null,
          message: "It is a link. Loom reads only a file that lies in the folder itself.",
        },
      });
    }
    expect(the("huge.json")!.broken).toEqual({
      line: null,
      message: "It is over 64 KB, far more than a theme holds.",
    });
    expect(the("bytes.json")!.broken?.line).toBe(1);
    expect(the("deep.json")!.broken?.line).toBe(1);
    expect(the("many.json")!.problems).toHaveLength(30);
    expect(the("fine.json")!.theme).toEqual(mine);

    // A folder takes a theme's place, and Loom goes on.
    rmSync(join(themes, "fine.json"));
    mkdirSync(join(themes, "fine.json"));
    await soon(() => expect(ids()).not.toContain("fine.json"));
    expect(await client.system.health()).toMatchObject({ status: "ok" });
    expect(JSON.stringify([...told, readdirSync(themes)])).not.toContain("Outside");
  });
});
