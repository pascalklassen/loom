import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, expect, test } from "vitest";
import { applyListDelta, type ListDelta, type LiveEvent } from "@loom/contract";
import { addMade, liveQueryOptions, type LiveQuerySource } from "./live-query.ts";

interface Item {
  id: string;
  n: number;
}
type Event = LiveEvent<Item[], ListDelta<Item>>;

/** A fake server stream: push events, see opens and cancels. */
function fakeStream() {
  const queue: Event[] = [];
  let wake: (() => void) | null = null;
  const opens: (string | undefined)[] = [];
  let aborted = 0;
  let seq = 0;
  const push = (event: Event) => {
    queue.push(event);
    wake?.();
  };
  const source: LiveQuerySource<Item[], ListDelta<Item>> = {
    queryKey: ["items"],
    async *open(resumeFrom, signal) {
      opens.push(resumeFrom);
      signal.addEventListener("abort", () => {
        aborted += 1;
        wake?.();
      });
      for (;;) {
        if (signal.aborted) return;
        const next = queue.shift();
        if (next) yield next;
        else await new Promise<void>((resolve) => (wake = resolve));
      }
    },
    apply: applyListDelta,
  };
  return {
    source,
    opens,
    aborted: () => aborted,
    snapshot: (data: Item[]) => push({ type: "snapshot", stream: "s", seq, data }),
    delta: (data: ListDelta<Item>) => push({ type: "delta", stream: "s", seq: (seq += 1), data }),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
let client: QueryClient;
afterEach(() => client?.clear());

test("resolves with the snapshot, then folds each delta into the cache", async () => {
  client = new QueryClient();
  const stream = fakeStream();
  stream.snapshot([{ id: "a", n: 1 }]);
  const data = await client.fetchQuery(liveQueryOptions(stream.source));
  expect(data).toEqual([{ id: "a", n: 1 }]);

  stream.delta({ type: "upsert", item: { id: "b", n: 1 } });
  stream.delta({ type: "upsert", item: { id: "a", n: 2 } });
  await settle();
  expect(client.getQueryData(["items"])).toEqual([
    { id: "a", n: 2 },
    { id: "b", n: 1 },
  ]);

  stream.delta({ type: "remove", id: "a" });
  await settle();
  expect(client.getQueryData(["items"])).toEqual([{ id: "b", n: 1 }]);
  expect(stream.opens).toEqual([undefined]);
});

test("deltas right behind the snapshot are not lost to the queryFn's result", async () => {
  client = new QueryClient();
  const stream = fakeStream();
  stream.snapshot([]);
  stream.delta({ type: "upsert", item: { id: "a", n: 1 } });
  stream.delta({ type: "upsert", item: { id: "b", n: 1 } });
  await client.fetchQuery(liveQueryOptions(stream.source));
  await settle();
  expect(client.getQueryData(["items"])).toEqual([
    { id: "a", n: 1 },
    { id: "b", n: 1 },
  ]);
});

test("the stream stops when Query drops the query, and restarts on the next use", async () => {
  client = new QueryClient();
  const stream = fakeStream();
  stream.snapshot([]);
  await client.fetchQuery(liveQueryOptions(stream.source));
  client.removeQueries({ queryKey: ["items"] });
  await settle();
  expect(stream.aborted()).toBe(1);

  stream.snapshot([{ id: "z", n: 1 }]);
  expect(await client.fetchQuery(liveQueryOptions(stream.source))).toEqual([{ id: "z", n: 1 }]);
  expect(stream.opens).toHaveLength(2);
});

test("what a call made is added once, and never over a newer one the server already sent", async () => {
  client = new QueryClient();
  const stream = fakeStream();
  addMade(client, stream.source, { id: "a", n: 1 });
  expect(client.getQueryData(["items"])).toBeUndefined();

  stream.snapshot([{ id: "a", n: 1 }]);
  await client.fetchQuery(liveQueryOptions(stream.source));
  addMade(client, stream.source, { id: "b", n: 1 });
  expect(client.getQueryData(["items"])).toEqual([
    { id: "a", n: 1 },
    { id: "b", n: 1 },
  ]);

  stream.delta({ type: "upsert", item: { id: "b", n: 2 } });
  await settle();
  addMade(client, stream.source, { id: "b", n: 1 });
  expect(client.getQueryData(["items"])).toEqual([
    { id: "a", n: 1 },
    { id: "b", n: 2 },
  ]);
});

test("a delta that can't be applied refetches a fresh snapshot", async () => {
  client = new QueryClient();
  const stream = fakeStream();
  const options = liveQueryOptions({
    ...stream.source,
    apply: (items: Item[], delta: ListDelta<Item>) => {
      if (delta.type === "remove") throw new Error("can't apply");
      return applyListDelta(items, delta);
    },
  });
  stream.snapshot([{ id: "a", n: 1 }]);
  // An observer makes the query active, so invalidating it refetches.
  const observer = new QueryObserver(client, options);
  const unsubscribe = observer.subscribe(() => {});
  await settle();
  expect(client.getQueryData(["items"])).toEqual([{ id: "a", n: 1 }]);

  stream.delta({ type: "remove", id: "a" });
  await settle();
  expect(stream.opens).toHaveLength(2);
  stream.snapshot([{ id: "fresh", n: 1 }]);
  await settle();
  expect(client.getQueryData(["items"])).toEqual([{ id: "fresh", n: 1 }]);
  expect(stream.aborted()).toBe(1);
  unsubscribe();
});
