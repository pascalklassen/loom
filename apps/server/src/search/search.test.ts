// How fast Search is over many Pages, as much as five thousand hold.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Page } from "@loom/contract";
import { openStores, type Stores } from "../db/stores.ts";
import { Search } from "./search.ts";

const count = 5000;
const syllables =
  "ba be da der die das en er ge gen haus in ke ko la le li lo ma me mi mo na ne ni pa pe ra re ri ro sa schl se si so ta te ti to un und über ung wa we wi wo zu".split(
    " ",
  );

let dataDir: string;
let stores: Stores;
let search: Search;
beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-search-"));
  stores = openStores(dataDir);
  // The same words each time, some of them common, as in any language.
  let seed = 1;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const word = () =>
    Array.from({ length: 1 + Math.floor(next() * 4) }, () => pick(syllables)).join("");
  const pick = <T>(from: readonly T[]) => from[Math.floor(next() ** 2 * from.length)]!;
  const words = Array.from({ length: 20_000 }, word);
  const sentence = (length: number) => Array.from({ length }, () => pick(words)).join(" ");
  stores.db.write((tx) => {
    for (let index = 0; index < count; index += 1) {
      const lines = Array.from({ length: 12 }, () => sentence(50));
      if (index % 50 === 0) lines.push("Schlüsselübergabe um 9 Uhr");
      const doc = {
        type: "doc",
        content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
      };
      tx.run(
        `INSERT INTO pages (id, project_id, title, doc, format, version, created_at, updated_at)
         VALUES (?, 'garden', ?, ?, 1, 1, ?, ?)`,
        `page-${index}`,
        sentence(4),
        JSON.stringify(doc),
        index,
        index,
      );
    }
  });
  search = new Search({
    db: stores.db,
    projects: () => [
      {
        id: "garden",
        name: "Garden",
        path: null,
        baseBranch: null,
        setupCommand: null,
        checkCommand: null,
        instructions: null,
        addedAt: 0,
      },
    ],
    workspaces: () => [],
    sessions: () => [],
    trash: () => [],
    pages: () =>
      stores.db
        .all<{ id: string; title: string; updated_at: number }>(
          "SELECT id, title, updated_at FROM pages",
        )
        .map(({ id, title, updated_at: at }): Page => ({
          id,
          title,
          projectId: "garden",
          workspaceId: null,
          parentId: null,
          position: 0,
          icon: null,
          database: false,
          wide: false,
          linksTo: [],
          createdAt: at,
          updatedAt: at,
        })),
  });
  await search.catchUp();
}, 60_000);
afterAll(() => {
  stores?.close();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

const find = (typed: string, after = 0) =>
  search.find(typed, { projectId: null, recent: [], after }).results;

test("all of them are there to be found", () => {
  expect(find("schlüsselübergabe", 99)).toHaveLength(1);
  expect(find("schlüsselübergabe", 100)).toHaveLength(0);
  expect(find("der", count - 1)).toHaveLength(1);
});

test.each([
  ["a rare word", "schlüsselübergabe"],
  ["a common one", "der"],
  ["several", "haus und garden"],
  ["with a short one", "uhr um"],
  ["with a common and a short one", "der um"],
  ["a short one alone", "ge"],
  ["one with a slip", "gartenhuas"],
])("over 5,000 Pages, %s is found within 100 ms", (_what, typed) => {
  // This thread's own time, the best of a few: a search waits for nothing, so
  // it takes that long on a machine that does nothing else.
  const times = Array.from({ length: 5 }, () => {
    const from = process.threadCpuUsage();
    find(typed);
    const { user, system } = process.threadCpuUsage(from);
    return (user + system) / 1000;
  });
  expect(Math.min(...times)).toBeLessThan(100);
});
