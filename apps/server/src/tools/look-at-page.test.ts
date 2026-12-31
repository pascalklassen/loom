import type { Page } from "@loom/contract";
import { expect, test } from "vitest";
import type { SessionTools } from "./session-tools.ts";
import { lookAtPage } from "./look-at-page.ts";

// What a chat's pictures of a Page may show. The pictures themselves only the desktop app
// takes: e2e/custom-blocks.spec.ts.

const page = (id: string, more: Partial<Page> = {}) =>
  ({ id, title: id, parentId: null, database: false, ...more }) as Page;
const list = (id: string) => page(id, { database: true });
const block = (id: string) => page(id, { block: true });

const beds = page("beds");
/** Its rows it sees, all but one of them by a Formula that reads what it doesn't. */
const jobs = list("jobs");
const sums = list("sums");
const named = list("named");
/** Its Source links to it, which shows it to the chat without its rows. */
const linked = list("linked");
const clock = block("clock");
const drawsJobs = block("draws-jobs");
const drawsSums = block("draws-sums");
const drawsElsewhere = block("draws-elsewhere");
const own = [beds, jobs, sums, named, clock, drawsJobs, drawsSums, drawsElsewhere];
const row = page("row", { parentId: sums.id });
const views: Record<string, string[]> = {
  [drawsJobs.id]: [jobs.id],
  [drawsSums.id]: [jobs.id, sums.id],
  [drawsElsewhere.id]: ["vault"],
};

function chat({ parts = 1, pictures = ["light", "dark", "narrow"] } = {}) {
  const asked: { mayDraw: string[]; part: number }[] = [];
  const tools = {
    sight: {
      pages: () => [...own, row, linked],
      changeable: () => [...own, row],
      seeing: () => () => true,
    },
    databases: {
      valuesOfRows: () => new Map(),
      viewsDrawnBy: (id: string) => (views[id] ?? []).map((databaseId) => ({ databaseId })),
      workedOut: (id: string) => ({
        setup: { properties: [{ id: "sum", name: "Sum", position: 0 }], views: [] },
        failureOf: (rowId: string) => (rowId === row.id ? { hidden: true } : undefined),
        namesUnseen: () => ({ problem: id === named.id }),
      }),
    },
    pictures: {
      page: async (_id: string, of: (typeof asked)[number]) => {
        asked.push(of);
        return { pictures: pictures.map((view) => ({ view, data: "" })), troubles: [], parts };
      },
    },
  } as unknown as SessionTools;
  return { tools, asked };
}

test("a picture draws only the Databases the chat sees all of, and the Custom blocks that draw no others", async () => {
  const { tools, asked } = chat();
  const { text, images } = await lookAtPage(beds, tools, 1);
  expect(asked).toEqual([{ mayDraw: [jobs.id, clock.id, drawsJobs.id], part: 1 }]);
  expect(text).toContain("in light; in dark; as on a phone.");
  expect(images).toHaveLength(3);
});

test("a Database it doesn't see all of gets no pictures at all", async () => {
  const { tools, asked } = chat();
  for (const each of [sums, named, linked]) {
    await expect(lookAtPage(each, tools, 1)).rejects.toThrow("doesn't see all");
  }
  expect(asked).toEqual([]);
  await lookAtPage(jobs, tools, 1);
});

test("a long Page says how many parts it has, and which one this is", async () => {
  const { text } = await lookAtPage(beds, chat({ parts: 3 }).tools, 2);
  expect(text).toContain("Part 2 of 3");
  const past = lookAtPage(beds, chat({ parts: 3, pictures: [] }).tools, 4);
  await expect(past).rejects.toThrow("only 3 parts");
});
