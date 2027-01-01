// @vitest-environment happy-dom
// An act that shows before the server has answered, over Pages and a Database at once.

import type { Page } from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, test } from "vitest";
import { pagesMoved, pagesRetitled } from "../pages/page-changes.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { aheadOf } from "./ahead.ts";
import { change, databaseNow, useAhead, withRow } from "./database-query.ts";
import {
  databasePage,
  jobs,
  nine,
  people,
  seedDatabase,
  setupOf,
  tenRows,
} from "./database-samples.ts";
import { goBack, mayGoBack, type Way } from "./ways-back.ts";

const [first, second] = [tenRows[0]!.page, tenRows[1]!.page];
const databaseId = databasePage.id;
const failed = "Couldn't change it";

/** A window that knows a Database, and a call that the test answers. */
function atDatabase() {
  const queryClient = new QueryClient();
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, [
    databasePage,
    people,
    ...tenRows.map(({ page }) => page),
  ]);
  seedDatabase(queryClient, databaseId, setupOf(nine), tenRows);
  const { promise, resolve, reject } = Promise.withResolvers<{ changes: number[] }>();
  const pageOf = (id: string) =>
    queryClient.getQueryData(pagesQuery.queryKey)!.find((page) => page.id === id)!;
  const whoOf = (id: string) =>
    databaseNow(queryClient, databaseId)!.rows.find(({ page }) => page === id)?.values[jobs.who.id];
  return { queryClient, call: () => promise, resolve, reject, pageOf, whoOf };
}

const gives = (who: string) => ({
  databaseId,
  apply: (known: Parameters<typeof withRow>[0]) => withRow(known, first.id, { [jobs.who.id]: who }),
});
const told = () => toast.getToasts().map((each) => ("title" in each ? each.title : ""));

afterEach(() => void toast.dismiss());

test("An act over a Database and its Pages shows both at once, and a refusal takes back both", async () => {
  const { queryClient, call, reject, pageOf, whoOf } = atDatabase();
  const [who, position] = [whoOf(first.id), first.position];
  const pages = pagesMoved(queryClient, first.id, { beside: second.id, edge: "after" });
  const acting = aheadOf(queryClient, { ...gives("Robin"), pages }, call, failed, "So it was.");
  expect(whoOf(first.id)).toBe("Robin");
  expect(pageOf(first.id).position).not.toBe(position);

  reject(new Error("There's no such row anymore."));
  expect(await acting).toBeNull();
  expect(whoOf(first.id)).toBe(who);
  expect(pageOf(first.id).position).toBe(position);
  expect(useAhead.getState().changes).toEqual([]);
  expect(told()).toEqual([failed]);
  expect(mayGoBack(queryClient, databaseId, false)).toBe(false);
});

test("What is done stays before the server's own word of it, and Ctrl+Z knows the way back", async () => {
  const { queryClient, call, resolve, pageOf, whoOf } = atDatabase();
  const pages = pagesRetitled(queryClient, new Map([[first.id, "Mow"]]));
  const acting = aheadOf(queryClient, { ...gives("Robin"), pages }, call, failed);
  resolve({ changes: [1, 2] });
  expect(await acting).toEqual({ changes: [1, 2] });
  expect(useAhead.getState().changes).toEqual([]);
  expect(whoOf(first.id)).toBe("Robin");
  expect(pageOf(first.id).title).toBe("Mow");
  expect(mayGoBack(queryClient, databaseId, false)).toBe(true);
  expect(told()).toEqual([]);
});

test("What others changed meanwhile stays when an act is refused", async () => {
  const { queryClient, call, reject, pageOf, whoOf } = atDatabase();
  const pages = pagesRetitled(
    queryClient,
    new Map([
      [first.id, "Mow"],
      [second.id, "Rake"],
    ]),
  );
  const acting = aheadOf(queryClient, { ...gives("Robin"), pages }, call, failed);
  queryClient.setQueryData<Page[]>(pagesQuery.queryKey, (all) =>
    all?.map((page) => (page.id === first.id ? { ...page, title: "Theirs" } : page)),
  );
  change(queryClient, databaseId, (known) =>
    withRow(known, second.id, { [jobs.who.id]: "Theirs" }),
  );
  expect(whoOf(first.id)).toBe("Robin");
  reject(new Error("No."));
  await acting;
  expect(pageOf(first.id).title).toBe("Theirs");
  expect(pageOf(second.id).title).toBe(second.title);
  expect(whoOf(second.id)).toBe("Theirs");
});

test("Ctrl+Z is that of the Database the person is at, and of none where they are in none", async () => {
  const { queryClient, call, resolve } = atDatabase();
  resolve({ changes: [1] });
  await aheadOf(queryClient, { pages: [{ ...people, title: "Them" }] }, call, failed);
  for (const id of [databaseId, people.id]) expect(mayGoBack(queryClient, id, false)).toBe(false);
  await aheadOf(queryClient, { ...gives("Robin"), at: people.id }, call, failed);
  expect(mayGoBack(queryClient, databaseId, false)).toBe(false);
  expect(mayGoBack(queryClient, people.id, false)).toBe(true);
});

test("What only the answer tells shows with it, and its own way back is the one taken", async () => {
  const { queryClient, call, resolve } = atDatabase();
  const done: string[] = [];
  const back = (): Way => async () => {
    done.push("taken back");
    return null;
  };
  const acting = aheadOf(
    queryClient,
    { databaseId, back, answered: ({ changes }) => done.push(`answered ${changes.length}`) },
    call,
    failed,
  );
  expect(done).toEqual([]);
  resolve({ changes: [] });
  await acting;
  expect(done).toEqual(["answered 0"]);
  goBack(queryClient, databaseId, false);
  await expect.poll(() => done).toEqual(["answered 0", "taken back"]);
});
