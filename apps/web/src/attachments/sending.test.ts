// Files on their way from this device, with a server that answers as Loom's does:
// `fetch` throws a TypeError when it can't be reached, and a refusal has a status.

import type { AttachmentArrival } from "@loom/contract";
import { beforeEach, expect, test, vi } from "vitest";
import { useConnection } from "../rpc/connection.ts";
import type { AttachmentServer } from "./attachment-server.ts";
import { blockComes, blockGoes, sendAttachment, tryAgain, useSending } from "./sending.ts";

class Server implements AttachmentServer {
  readonly parts = new Map<string, string>();
  /** What goes wrong with one, for as long as it is here. */
  readonly trouble = new Map<string, () => Error>();
  /** The calls so far, by what they were about. */
  readonly calls: string[] = [];
  states = async () => [];
  fetchPicture = async () => null;
  titleOf = async () => null;
  url = () => "";
  begin = (id: string, size: number) => this.#answer(id, size);
  send = async (id: string, size: number, at: number, part: Blob): Promise<AttachmentArrival> => {
    const words = await part.text();
    await this.#answer(id, size);
    this.parts.set(id, (this.parts.get(id) ?? "").slice(0, at) + words);
    return this.#answer(id, size);
  };
  async #answer(id: string, size: number): Promise<AttachmentArrival> {
    this.calls.push(id);
    const error = this.trouble.get(id)?.();
    if (error) throw error;
    const have = this.parts.get(id)?.length ?? 0;
    return { have, here: have === size };
  }
}

const unreachable = () => new TypeError("Failed to fetch");
const refusing = (status: number) => () => Object.assign(new Error("No"), { status });
const gone = () => Promise.reject(new DOMException("It changed", "NotReadableError"));
/** A file that was changed or deleted since it was picked. */
function goneFile(words: string): Blob {
  const file = new Blob([words]);
  return Object.assign(file, {
    slice: () => Object.assign(new Blob([words]), { arrayBuffer: gone, text: gone }),
  });
}

let server: Server;
/** Each test's own, as a file that is on its way holds up those of the next one. */
let count = 0;
const name = (what: string) => `${what}-${count}`;
beforeEach(() => {
  count += 1;
  server = new Server();
  useSending.setState({ files: {}, notKept: {} });
  useConnection.setState({ open: true });
});
const aPage = { pageId: "a Page", name: "beans.csv" };
const another = { pageId: "another Page", name: "beans.csv" };
const standing = (id: string) => useSending.getState().files[id];
const arrives = (id: string, words: string) =>
  vi.waitFor(() => expect([standing(id), server.parts.get(id)]).toEqual([undefined, words]));
/** One for each lane, and one behind each of them. */
const four = ["a", "b", "c", "d"];
const sendFour = () =>
  four.map(name).forEach((id) => sendAttachment(server, id, new Blob([id]), aPage));

test.each([
  ["a full disk", 500],
  ["a refusal", 400],
])("%s is no lost connection: it says so, and the next ones go", async (_, status) => {
  server.trouble.set(name("a"), refusing(status));
  server.trouble.set(name("b"), refusing(status));
  sendFour();
  await arrives(name("c"), name("c"));
  await arrives(name("d"), name("d"));
  expect(standing(name("a"))?.trouble).toBe("refused");

  server.trouble.clear();
  tryAgain(server, name("a"));
  expect(standing(name("a"))?.trouble).toBeNull();
  await arrives(name("a"), name("a"));
});

test("what Loom failed with is tried again by itself, after longer and longer", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    server.trouble.set(name("a"), refusing(500));
    sendAttachment(server, name("a"), new Blob(["beans"]), aPage);
    const tries = () => server.calls.length;
    await vi.waitFor(() => expect(tries()).toBe(1));
    await vi.advanceTimersByTimeAsync(6_000);
    await vi.waitFor(() => expect(tries()).toBe(2));
    expect(standing(name("a"))?.trouble).toBe("refused");
    await vi.advanceTimersByTimeAsync(6_000);
    expect(tries()).toBe(2);
    server.trouble.clear();
    await vi.advanceTimersByTimeAsync(6_000);
    await arrives(name("a"), "beans");
  } finally {
    vi.useRealTimers();
  }
});

test("a file that Loom only fails with at the end is tried again after longer and longer, though its parts arrive", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const id = name("a");
    const begin = vi.spyOn(server, "begin").mockResolvedValue({ have: 0, here: false });
    vi.spyOn(server, "send").mockImplementation(async (_id, size, at, part) => {
      if (at + part.size === size) throw refusing(500)();
      return { have: at + part.size, here: false };
    });
    sendAttachment(server, id, new Blob(["x".repeat(3 * 1024 * 1024)]), aPage);
    const failed = () => vi.waitFor(() => expect(standing(id)?.trouble).toBe("refused"));
    await failed();
    for (let second = 0; second < 120; second += 1) {
      await vi.advanceTimersByTimeAsync(1_000);
      await failed();
    }
    // After 5, 15, 35 and 75 seconds.
    expect(begin).toHaveBeenCalledTimes(5);
  } finally {
    vi.useRealTimers();
  }
});

test("a file that nothing shows any more isn't tried again", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    server.trouble.set(name("a"), refusing(500));
    sendAttachment(server, name("a"), new Blob(["beans"]), aPage);
    await vi.waitFor(() => expect(standing(name("a"))?.trouble).toBe("refused"));
    blockGoes(name("a"), aPage.pageId);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.calls).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

test("a tunnel that can't reach Loom is waited for, though the connection still looks open", async () => {
  server.trouble.set(name("a"), refusing(530));
  sendAttachment(server, name("a"), new Blob(["beans"]), aPage);
  await vi.waitFor(() => expect(standing(name("a"))?.waits).toBe(true));
  server.trouble.clear();
  await vi.waitFor(() => expect(server.parts.get(name("a"))).toBe("beans"), 3_000);
});

test("a file that changed or went away on this device isn't sent, and says so", async () => {
  sendAttachment(server, name("a"), goneFile("beans"), aPage);
  sendAttachment(server, name("b"), goneFile("beans"), aPage);
  sendAttachment(server, name("c"), new Blob(["peas"]), aPage);
  await arrives(name("c"), "peas");
  expect(standing(name("a"))?.trouble).toBe("unreadable");
  // Added once more it is another file, by the same name.
  sendAttachment(server, name("a"), new Blob(["beans"]), aPage);
  await arrives(name("a"), "beans");
});

test.each([
  ["cut off", unreachable],
  ["a server that is starting, behind another", refusing(502)],
  ["a part that stopped coming", refusing(408)],
])("%s waits, and goes on by itself", async (_, trouble) => {
  for (const id of four) server.trouble.set(name(id), trouble);
  sendFour();
  await vi.waitFor(() => expect(standing(name("b"))?.waits).toBe(true));
  expect(standing(name("a"))).toMatchObject({ waits: true, trouble: null });
  server.trouble.clear();
  useConnection.setState({ open: false });
  useConnection.setState({ open: true });
  for (const id of four) await arrives(name(id), name(id));
});

test("one whose block is removed is sent no more, until the block is back", async () => {
  const id = name("a");
  server.trouble.set(id, unreachable);
  sendAttachment(server, id, new Blob(["beans"]), aPage);
  blockComes(server, id, aPage);
  blockComes(server, id, another);
  await vi.waitFor(() => expect(standing(id)?.waits).toBe(true));
  blockGoes(id, another.pageId);
  blockGoes(id, aPage.pageId);
  server.trouble.clear();
  useConnection.setState({ open: false });
  useConnection.setState({ open: true });
  sendAttachment(server, name("b"), new Blob(["peas"]), aPage);
  sendAttachment(server, name("c"), new Blob(["peas"]), aPage);
  await arrives(name("b"), "peas");
  await arrives(name("c"), "peas");
  expect(server.parts.has(id)).toBe(false);
  // As an undo does, or a paste into another Page.
  blockComes(server, id, another);
  await arrives(id, "beans");
});

test("one that stands in two Pages goes on while either holds it", async () => {
  const id = name("a");
  server.trouble.set(id, unreachable);
  sendAttachment(server, id, new Blob(["beans"]), aPage);
  blockComes(server, id, another);
  await vi.waitFor(() => expect(standing(id)?.waits).toBe(true));
  blockGoes(id, aPage.pageId);
  server.trouble.clear();
  useConnection.setState({ open: false });
  useConnection.setState({ open: true });
  await arrives(id, "beans");
});
