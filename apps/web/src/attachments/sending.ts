// The Attachments this device is still sending. They stand in their Page at once, by
// the hash of their content, and are sent a part at a time while the person goes on,
// also on another Page. What the connection cuts off goes on from where it was; any
// other trouble ends it until the person tries again, and lets the next one go. So does
// removing the last block that shows it, until that is back. They are kept in memory,
// so closing Loom ends it.

import { create } from "zustand";
import { useConnection } from "../rpc/connection.ts";
import type { AttachmentServer } from "./attachment-server.ts";

export interface Sending {
  /** Shows it from this device, while it isn't on the server. */
  url: string;
  file: Blob;
  /** How many bytes have arrived. */
  sent: number;
  /** Whether the connection was lost, so that it waits to go on by itself. */
  waits: boolean;
  /** Why it isn't sent and won't be by itself: `refused`, or this device can't read the file any more. */
  trouble: SendingTrouble | null;
}
export type SendingTrouble = "refused" | "unreadable";

export const useSending = create<{ files: Readonly<Record<string, Sending>> }>()(() => ({
  files: {},
}));

const partBytes = 1024 * 1024;
const [firstWaitMs, longestWaitMs] = [1000, 30_000];
/** So many go at a time; the others wait their turn. */
const lanes: Promise<void>[] = [Promise.resolve(), Promise.resolve()];
let nextLane = 0;

/** Each one's turn, from when it joins a lane. Without it, or with a newer one, it is sent no more. */
const turns = new Map<string, object>();
/** The Pages whose text shows one, as far as they were open here. */
const standsIn = new Map<string, Set<string>>();
/** Those that no Page shows any more, before they were sent. */
const stopped = new Set<string>();

/** Sends one that goes into this Page, until it is there. */
export function sendAttachment(
  server: AttachmentServer,
  id: string,
  file: Blob,
  pageId: string,
): void {
  const before = useSending.getState().files[id];
  holds(id, pageId);
  if (before && turns.has(id)) return;
  // The one from before may be a file that can't be read any more.
  if (before) URL.revokeObjectURL(before.url);
  const sending = { url: URL.createObjectURL(file), file, sent: 0, waits: false, trouble: null };
  useSending.setState(({ files }) => ({ files: { ...files, [id]: sending } }));
  queue(server, id);
}

/** Sends one again that was refused or couldn't be read. */
export function tryAgain(server: AttachmentServer, id: string): void {
  if (turns.has(id) || !change(id, { waits: false, trouble: null })) return;
  queue(server, id);
}

/** A block that shows one is in this Page. */
export function blockComes(server: AttachmentServer, id: string, pageId: string): void {
  if (!useSending.getState().files[id]) return;
  holds(id, pageId);
  if (stopped.delete(id)) queue(server, id);
}

/** The last block that shows one is gone from this Page. It can come back, so its file stays at hand. */
export function blockGoes(id: string, pageId: string): void {
  const pages = standsIn.get(id);
  pages?.delete(pageId);
  if (pages?.size !== 0 || !turns.delete(id)) return;
  stopped.add(id);
  change(id, { waits: true });
}

function holds(id: string, pageId: string): void {
  standsIn.set(id, (standsIn.get(id) ?? new Set()).add(pageId));
}

function queue(server: AttachmentServer, id: string): void {
  const turn = {};
  stopped.delete(id);
  turns.set(id, turn);
  const lane = nextLane;
  nextLane = (nextLane + 1) % lanes.length;
  lanes[lane] = lanes[lane]!.then(() => untilThere(server, id, turn));
}

/** Changes how it stands with one. False when it isn't on its way from here. */
function change(id: string, now: Partial<Sending>): boolean {
  const { files } = useSending.getState();
  if (!files[id]) return false;
  useSending.setState({ files: { ...files, [id]: { ...files[id], ...now } } });
  return true;
}

async function untilThere(server: AttachmentServer, id: string, turn: object): Promise<void> {
  const isOver = () => turns.get(id) !== turn || !useSending.getState().files[id];
  const fails = (trouble: SendingTrouble) => {
    if (isOver()) return;
    turns.delete(id);
    change(id, { waits: false, trouble });
  };
  let waitMs = firstWaitMs;
  while (!isOver()) {
    const { file } = useSending.getState().files[id]!;
    try {
      let { have, here } = await server.begin(id, file.size);
      while (!here) {
        if (isOver()) return;
        change(id, { sent: have, waits: false });
        const at = have;
        const part = await inMemory(file.slice(at, at + partBytes));
        if (!part) return fails("unreadable");
        ({ have, here } = await server.send(id, file.size, at, part));
        if (!here && have === at) return fails("refused");
        waitMs = firstWaitMs;
      }
      return done(id);
    } catch (error) {
      if (!mayPass(error)) return fails("refused");
      if (isOver()) return;
      change(id, { waits: true });
      await soon(waitMs);
      waitMs = Math.min(waitMs * 2, longestWaitMs);
    }
  }
}

/**
 * Read before it is sent: to `fetch` a file that was changed or deleted since it was
 * picked looks like a lost connection. Null when it can't be read.
 */
const inMemory = (part: Blob): Promise<Blob | null> =>
  part.arrayBuffer().then(
    (bytes) => new Blob([bytes]),
    () => null,
  );

/** Whether it goes on by itself: Loom can't be reached or is starting, or this device is signed out. */
function mayPass(error: unknown): boolean {
  const { status } = error as { status?: number };
  if (status === undefined || !useConnection.getState().open) return true;
  return [401, 408, 429, 502, 503, 504].includes(status);
}

function done(id: string): void {
  const { [id]: sent, ...files } = useSending.getState().files;
  useSending.setState({ files });
  turns.delete(id);
  standsIn.delete(id);
  stopped.delete(id);
  // What shows it goes on showing it until the server's own is loaded.
  if (sent) setTimeout(() => URL.revokeObjectURL(sent.url), 60_000);
}

/** Waits that long, or until the connection is back. */
function soon(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const go = () => {
      clearTimeout(timer);
      stop();
      resolve();
    };
    const timer = setTimeout(go, ms);
    const stop = useConnection.subscribe(({ open }, before) => {
      if (open && !before.open) go();
    });
  });
}
