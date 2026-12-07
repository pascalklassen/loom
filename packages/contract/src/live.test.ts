import { expect, test } from "vitest";
import {
  followLive,
  parseResumeToken,
  resumeToken,
  type LiveEvent,
  type LiveStatus,
} from "./live.ts";

type Event = LiveEvent<number, number>;
const snapshot = (stream: string, seq: number): Event => ({
  type: "snapshot",
  stream,
  seq,
  data: seq,
});
const delta = (stream: string, seq: number): Event => ({ type: "delta", stream, seq, data: seq });

/** Each call to `open` plays the next script; a script ending in "fail" throws. */
function scripted(scripts: (Event | "fail")[][]) {
  const tokens: (string | undefined)[] = [];
  const open = async function* (resumeFrom: string | undefined) {
    tokens.push(resumeFrom);
    const script = scripts.shift();
    if (!script) throw new Error("no more scripts");
    for (const step of script) {
      if (step === "fail") throw new Error("connection dropped");
      yield step;
    }
  };
  return { open, tokens };
}

function recorder() {
  const seen: string[] = [];
  const statuses: LiveStatus[] = [];
  return {
    seen,
    statuses,
    handlers: {
      snapshot: (data: number, seq: number) => seen.push(`snapshot ${data}@${seq}`),
      delta: (data: number, seq: number) => seen.push(`delta ${data}@${seq}`),
      status: (status: LiveStatus) => statuses.push(status),
    },
  };
}

const noDelay = { retryDelay: () => 0 };

test("resumes from the last seq and applies each delta once", async () => {
  const { open, tokens } = scripted([
    [snapshot("a", 3), delta("a", 4), delta("a", 5), "fail"],
    // The server replays from 5 but also repeats 5: it must be skipped.
    [delta("a", 5), delta("a", 6), delta("a", 7)],
  ]);
  const { seen, statuses, handlers } = recorder();

  await followLive(open, handlers, noDelay);

  expect(tokens).toEqual([undefined, "a:5"]);
  expect(seen).toEqual(["snapshot 3@3", "delta 4@4", "delta 5@5", "delta 6@6", "delta 7@7"]);
  expect(statuses).toEqual(["connecting", "live", "reconnecting", "live"]);
});

test("takes a fresh snapshot when the stream changed", async () => {
  const { open, tokens } = scripted([
    [snapshot("a", 1), delta("a", 2), "fail"],
    [snapshot("b", 0), delta("b", 1)],
  ]);
  const { seen, handlers } = recorder();

  await followLive(open, handlers, noDelay);

  expect(tokens).toEqual([undefined, "a:2"]);
  expect(seen).toEqual(["snapshot 1@1", "delta 2@2", "snapshot 0@0", "delta 1@1"]);
});

test("reopens from the last applied seq after a gap", async () => {
  const { open, tokens } = scripted([
    [snapshot("a", 1), delta("a", 2), delta("a", 4)],
    [delta("a", 3), delta("a", 4)],
  ]);
  const { seen, handlers } = recorder();

  await followLive(open, handlers, noDelay);

  expect(tokens).toEqual([undefined, "a:2"]);
  expect(seen).toEqual(["snapshot 1@1", "delta 2@2", "delta 3@3", "delta 4@4"]);
});

test("stops when the signal aborts", async () => {
  const abort = new AbortController();
  const { open } = scripted([["fail"], ["fail"], ["fail"]]);
  const { handlers } = recorder();
  const done = followLive(open, handlers, { signal: abort.signal, retryDelay: () => 10_000 });
  abort.abort();
  await expect(done).resolves.toBeUndefined();
});

test("resume tokens round-trip", () => {
  expect(parseResumeToken(resumeToken("s-1:x", 42))).toEqual({ stream: "s-1:x", seq: 42 });
  expect(parseResumeToken(undefined)).toBeNull();
  expect(parseResumeToken("nocolon")).toBeNull();
  expect(parseResumeToken(":4")).toBeNull();
  expect(parseResumeToken("a:-1")).toBeNull();
  expect(parseResumeToken("a:1.5")).toBeNull();
});
