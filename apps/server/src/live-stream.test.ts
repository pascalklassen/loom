import { expect, test } from "vitest";
import { resumeToken, type LiveEvent } from "@loom/contract";
import { LiveStream } from "./live-stream.ts";

function counterStream(capacity: number, bunch?: number) {
  let count = 0;
  const stream = new LiveStream<number, number>({
    snapshot: () => count,
    capacity,
    ...(bunch ? { bunch } : {}),
  });
  const bump = (times = 1) => {
    for (let i = 0; i < times; i += 1) stream.publish((count += 1));
  };
  return { stream, bump };
}

async function take<T>(iterator: AsyncIterator<T>, n: number): Promise<T[]> {
  const out: T[] = [];
  while (out.length < n) {
    const next = await iterator.next();
    if (next.done) break;
    out.push(next.value);
  }
  return out;
}

const brief = (events: LiveEvent<number, number>[]) => events.map((e) => `${e.type}@${e.seq}`);

test("a new subscriber gets a snapshot, then live deltas", async () => {
  const { stream, bump } = counterStream(10);
  bump(3);
  const events = stream.follow(undefined);
  const first = await events.next();
  expect(first.value).toEqual({ type: "snapshot", stream: stream.id, seq: 3, data: 3 });
  bump(2);
  expect(brief(await take(events, 2))).toEqual(["delta@4", "delta@5"]);
  await events.return();
  expect(stream.subscriberCount).toBe(0);
});

test("a resume within the ring replays only what was missed", async () => {
  const { stream, bump } = counterStream(10);
  bump(5);
  const events = stream.follow(resumeToken(stream.id, 2));
  expect(brief(await take(events, 3))).toEqual(["delta@3", "delta@4", "delta@5"]);
  await events.return();
});

test("a resume older than the ring, from the future, or from another stream gets a snapshot", async () => {
  const { stream, bump } = counterStream(3);
  bump(10); // the ring holds seqs 8 to 10; resuming from 7 still works
  for (const token of [
    resumeToken(stream.id, 6),
    resumeToken(stream.id, 11),
    resumeToken("other", 9),
    "garbage",
  ]) {
    const events = stream.follow(token);
    expect(brief(await take(events, 1))).toEqual(["snapshot@10"]);
    await events.return();
  }
  const events = stream.follow(resumeToken(stream.id, 7));
  expect(brief(await take(events, 3))).toEqual(["delta@8", "delta@9", "delta@10"]);
  await events.return();
});

test("a subscriber that falls a ring's length behind is ended", async () => {
  const { stream, bump } = counterStream(3);
  const events = stream.follow(undefined);
  await events.next(); // the snapshot; the subscription is now registered
  bump(10);
  const received = await take(events, 100);
  // It got the first delta, then the queue held more than 3 and it ended.
  expect(received.length).toBeLessThan(10);
  expect(stream.subscriberCount).toBe(0);
});

test("many deltas at once come as one snapshot where that is asked for", async () => {
  const { stream, bump } = counterStream(30, 3);
  const events = stream.follow(undefined);
  await events.next();
  bump(3);
  expect(brief(await take(events, 3))).toEqual(["delta@1", "delta@2", "delta@3"]);
  bump(20);
  bump();
  expect(brief(await take(events, 1))).toEqual(["snapshot@24"]);
  // More than the ring holds, and while it was still at the one before.
  bump(100);
  expect(brief(await take(events, 1))).toEqual(["snapshot@124"]);
  bump();
  expect(brief(await take(events, 1))).toEqual(["delta@125"]);
  await events.return();
});

test("aborting the signal ends the subscription", async () => {
  const { stream } = counterStream(3);
  const abort = new AbortController();
  const events = stream.follow(undefined, abort.signal);
  await events.next();
  const pending = events.next();
  abort.abort();
  expect((await pending).done).toBe(true);
  expect(stream.subscriberCount).toBe(0);
});

test("subscribers coming and going are reported with their count", async () => {
  const counts: number[] = [];
  const stream = new LiveStream<number, number>({
    snapshot: () => 0,
    onSubscribers: (count) => counts.push(count),
  });
  const first = stream.follow(undefined);
  const second = stream.follow(undefined);
  await first.next();
  await second.next();
  await first.return();
  await second.return();
  expect(counts).toEqual([1, 2, 1, 0]);
});
