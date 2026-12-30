// The Attachments this device is still sending. They stand in their Page at once, by
// the hash of their content, and are sent a part at a time while the person goes on,
// also on another Page. What the connection cuts off goes on from where it was; any
// other trouble lets the next one go. What went wrong at Loom, as with a full disk, is
// tried again now and then; what it refuses only once the person tries again. So does
// taking it out of the last Page and message that show it, until it is back. Those in a
// Page, or of a message that waits for them, are kept on this device until they are
// there (kept-files.ts), so that closing Loom doesn't end it either: any window of it
// goes on.

import { create } from "zustand";
import { useConnection } from "../rpc/connection.ts";
import type { AttachmentServer } from "./attachment-server.ts";
import { alsoFor, arrived, goneFrom, keepFile, keptFile, keptFiles } from "./kept-files.ts";

export interface Sending {
  /** Shows it from this device, while it isn't on the server. */
  url: string;
  file: Blob;
  /** How many bytes have arrived. */
  sent: number;
  /**
   * Whether Loom couldn't be reached with it, or with those it waits its turn behind, so
   * that it goes on by itself.
   */
  waits: boolean;
  /**
   * Why it isn't sent: `refused`, which also stands while Loom fails with it and it is tried
   * again now and then, or this device can't read the file any more.
   */
  trouble: SendingTrouble | null;
}
export type SendingTrouble = "refused" | "unreadable";

export const useSending = create<{
  files: Readonly<Record<string, Sending>>;
  /** The names of those that this device has no room to keep, by id. */
  notKept: Readonly<Record<string, string>>;
}>()(() => ({ files: {}, notKept: {} }));

const partBytes = 1024 * 1024;
const [firstWaitMs, longestWaitMs] = [1000, 30_000];
/** Loom itself failed with it: a full disk isn't sent the same part every few seconds. */
const [firstPauseMs, longestPauseMs] = [5_000, 300_000];
/** So many go at a time; the others wait their turn. */
const lanes: Promise<void>[] = [Promise.resolve(), Promise.resolve()];
let nextLane = 0;

/** Each one's turn, from when it is asked for. Without it, or with a newer one, it is sent no more. */
const turns = new Map<string, object>();
/** Those whose turn has come, by id. */
const underWay = new Set<string>();
/** Those that nothing shows any more, before they were sent. */
const stopped = new Set<string>();
/** How long those rest that Loom failed with, until they are tried again. */
const pauses = new Map<string, number>();
/** How much of each had arrived at most. The same bytes once more, after the last step failed, get it no further. */
const furthest = new Map<string, number>();
/** What shows one, as far as this window knows: Pages by their id, and messages being written. */
const shownIn = new Map<string, Set<string>>();
const messages = "messages";
/** Those that are kept for a message of this window. */
const ofMessages = new Set<string>();
/** Those that were in a Page, or of a message that waits, by id, each until what this device keeps of it is settled. */
const keeping = new Map<string, Promise<void>>();
/** Tells the other windows of a file that is kept, so that one goes on when this is closed. */
const windows = new BroadcastChannel("loom.files-to-send");

// ---------------------------------------------------------------- what shows one

/** Sends one, until it is there. One of a Page is kept on this device until then; without `page` it is a message's. */
export function sendAttachment(
  server: AttachmentServer,
  id: string,
  file: Blob,
  page?: { pageId: string; name: string },
): void {
  const before = useSending.getState().files[id];
  if (!before) shownIn.delete(id);
  shows(id, page?.pageId ?? messages);
  const goesAlready = before && turns.has(id);
  if (!goesAlready) {
    // The one from before may be a file that can't be read any more.
    if (before) URL.revokeObjectURL(before.url);
    begins(id, file);
  }
  if (page) keep(id, page.name, page.pageId);
  if (!goesAlready) takeTurn(server, id);
}

/** Sends one again that was refused or couldn't be read. */
export function tryAgain(server: AttachmentServer, id: string): void {
  // One that is just tried again by itself shows its trouble until that went well.
  if (turns.has(id) && !useSending.getState().files[id]?.trouble) return;
  if (!change(id, { waits: false, trouble: null })) return;
  pauses.delete(id);
  if (!turns.has(id)) takeTurn(server, id);
}

/** A block that shows one is in this Page. */
export function blockComes(
  server: AttachmentServer,
  id: string,
  { pageId, name }: { pageId: string; name: string },
): void {
  const shown = shownIn.get(id);
  if (!shown || !useSending.getState().files[id]) return;
  if (!shown.has(pageId)) {
    shows(id, pageId);
    keep(id, name, pageId);
  }
  if (stopped.has(id)) takeTurn(server, id);
}

/** The last block that shows one is gone from this Page. */
export function blockGoes(id: string, pageId: string): void {
  if (keeping.has(id)) settle(id, () => goneFrom(id, pageId));
  hides(id, pageId);
}

/** Keeps one of a message that waits for it, as if that were a Page. */
export function keepForMessage(id: string, name: string): void {
  if (!useSending.getState().files[id] || ofMessages.has(id)) return;
  ofMessages.add(id);
  shows(id, messages);
  keep(id, name, messages);
}

/**
 * Keeps one for a quick note, also once it has arrived, until `letGoFor` it: nothing at Loom
 * holds it before the note is written, so it may be cleaned up there while that waits.
 */
export function holdFor(id: string, name: string, note: string): void {
  if (useSending.getState().files[id]) {
    shows(id, note);
    keep(id, name, note);
  } else settle(id, () => alsoFor(id, note));
}

/** That quick note doesn't need it any more. */
export function letGoFor(id: string, note: string): void {
  settle(id, () => goneFrom(id, note));
  hides(id, note);
}

/** No message that is being written, or waits, has it any more. */
export function stopSending(id: string): void {
  if (ofMessages.delete(id)) settle(id, () => goneFrom(id, messages));
  hides(id, messages);
}

function shows(id: string, where: string): void {
  shownIn.set(id, (shownIn.get(id) ?? new Set()).add(where));
}

function hides(id: string, where: string): void {
  const shown = shownIn.get(id);
  shown?.delete(where);
  if (shown?.size) return;
  if (!keeping.has(id)) return done(id);
  isSettled(id);
  // A block can come back, by an undo or a paste, so its file stays at hand.
  if (!turns.delete(id)) return;
  stopped.add(id);
  change(id, { waits: true });
}

// ---------------------------------------------------------------- keeping them

/** One thing after the other, so that the last one counts. */
function settle(id: string, next: () => Promise<void>): void {
  keeping.set(id, (keeping.get(id) ?? Promise.resolve()).then(next));
}

function keep(id: string, name: string, pageId: string): void {
  const { file } = useSending.getState().files[id]!;
  settle(id, async () => {
    if (await keepFile({ id, name, file }, pageId)) {
      isSettled(id);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has none
      windows.postMessage(id);
    } else if (useSending.getState().files[id] && shownIn.get(id)?.has(pageId)) {
      // Taken out of there meanwhile, it is nothing to keep, though the file stays at hand.
      useSending.setState(({ notKept }) => ({ notKept: { ...notKept, [id]: name } }));
    }
  });
}

/** Whether this device keeps one of this window's until it is there, or it is there already. */
export async function isKept(id: string): Promise<boolean> {
  await keeping.get(id);
  return useSending.getState().notKept[id] === undefined;
}

/** Whether one is there, or nothing shows it any more. While a window is sending it, that is waited for. */
export async function hasLeft(id: string): Promise<boolean> {
  await navigator.locks.request(turnOf(id), () => {});
  return !(await isToSend(id));
}

/** Whether this device keeps one that Loom doesn't have yet. */
async function isToSend(id: string): Promise<boolean> {
  const kept = await keptFile(id);
  return kept !== undefined && !kept.hasArrived;
}

/** Whether this device could keep it matters no more. */
function isSettled(id: string): void {
  const { [id]: name, ...notKept } = useSending.getState().notKept;
  if (name !== undefined) useSending.setState({ notKept });
}

/**
 * Goes on with what this device keeps: of windows that are gone, now, and of others as
 * soon as they add something.
 */
export function sendKeptFiles(server: AttachmentServer): () => void {
  const goOn = () => void sendKeptNow(server);
  goOn();
  windows.addEventListener("message", goOn);
  return () => windows.removeEventListener("message", goOn);
}

/** The same once, with all that it keeps now. */
export async function sendKeptNow(server: AttachmentServer): Promise<void> {
  for (const { id, file, pageIds, hasArrived } of await keptFiles()) {
    if (stopped.has(id) || hasArrived) continue;
    const isHere = useSending.getState().files[id] !== undefined;
    if (!isHere) shownIn.set(id, new Set());
    for (const pageId of pageIds) shows(id, pageId);
    if (!keeping.has(id)) keeping.set(id, Promise.resolve());
    if (isHere) continue;
    begins(id, file);
    // By the time it is its turn, another window may have sent it, or let go of it.
    takeTurn(server, id, () => isToSend(id));
  }
}

// ---------------------------------------------------------------- sending them

function begins(id: string, file: Blob): void {
  const sending = { url: URL.createObjectURL(file), file, sent: 0, waits: false, trouble: null };
  useSending.setState(({ files }) => ({ files: { ...files, [id]: sending } }));
}

/** The lock that the window has which sends it. */
const turnOf = (id: string) => `loom.attachment.${id}`;

/** Has it sent once no other window sends it, and no other file is before it. */
function takeTurn(
  server: AttachmentServer,
  id: string,
  isWanted: () => Promise<boolean> = async () => true,
): void {
  const turn = {};
  stopped.delete(id);
  turns.set(id, turn);
  tellTheRest();
  const isOver = () => turns.get(id) !== turn || !useSending.getState().files[id];
  void navigator.locks.request(turnOf(id), async () => {
    if (await isWanted()) await inALane(() => untilThere(server, id, isOver), id);
    else if (!isOver()) done(id);
    const isHere = () => useSending.getState().files[id] !== undefined;
    if (isHere()) return;
    if (keeping.has(id)) settle(id, () => arrived(id));
    await keeping.get(id);
    if (!isHere()) for (const known of [stopped, shownIn, keeping, ofMessages]) known.delete(id);
  });
}

function inALane(send: () => Promise<void>, id: string): Promise<void> {
  const lane = nextLane;
  nextLane = (nextLane + 1) % lanes.length;
  return (lanes[lane] = lanes[lane]!.then(async () => {
    underWay.add(id);
    await send();
    underWay.delete(id);
    tellTheRest();
  }));
}

async function untilThere(
  server: AttachmentServer,
  id: string,
  isOver: () => boolean,
): Promise<void> {
  const fails = (trouble: SendingTrouble) => {
    if (isOver()) return;
    turns.delete(id);
    change(id, { waits: false, trouble });
  };
  let waitMs = firstWaitMs;
  let isCopy = false;
  while (!isOver()) {
    const { file } = useSending.getState().files[id]!;
    try {
      let { have, here } = await server.begin(id, file.size);
      while (!here) {
        if (isOver()) return;
        change(id, { sent: have, waits: false });
        const before = Math.max(have, furthest.get(id) ?? 0);
        const at = have;
        const part = await inMemory(file.slice(at, at + partBytes));
        if (!part) break;
        ({ have, here } = await server.send(id, file.size, at, part));
        if (!here && have === at) return fails("refused");
        furthest.set(id, Math.max(have, before));
        if (have <= before) continue;
        waitMs = firstWaitMs;
        if (pauses.delete(id)) change(id, { trouble: null });
      }
      if (here) return done(id);
      // This device may have a copy of its own.
      const copy = isCopy ? undefined : await copyOf(id);
      if (!copy) return fails("unreadable");
      isCopy = true;
      change(id, { file: copy, url: URL.createObjectURL(copy) });
    } catch (error) {
      if (isOver()) return;
      if (!mayPass(error)) {
        fails("refused");
        if ((error as { status?: number }).status === 500) triesLater(server, id);
        return;
      }
      change(id, { waits: true });
      await soon(waitMs, isOver);
      waitMs = Math.min(waitMs * 2, longestWaitMs);
    }
  }
}

/** Has one that Loom failed with sent again after a while, longer each time. The others go meanwhile. */
function triesLater(server: AttachmentServer, id: string): void {
  const pauseMs = pauses.get(id) ?? firstPauseMs;
  pauses.set(id, Math.min(pauseMs * 2, longestPauseMs));
  const { url } = useSending.getState().files[id]!;
  const isOver = () => {
    const now = useSending.getState().files[id];
    // Sent by hand meanwhile, or added anew, or nothing shows it any more.
    return turns.has(id) || now?.url !== url || !shownIn.get(id)?.size;
  };
  void soon(pauseMs, isOver).then(() => {
    if (!isOver()) takeTurn(server, id);
  });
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

async function copyOf(id: string): Promise<Blob | undefined> {
  await keeping.get(id);
  return (await keptFile(id))?.file;
}

/**
 * Whether it goes on by itself: Loom can't be reached or is starting, or this device is
 * signed out. What stands before Loom, as Cloudflare does, has numbers of its own from 500 on.
 */
function mayPass(error: unknown): boolean {
  const { status } = error as { status?: number };
  if (status === undefined || !useConnection.getState().open) return true;
  return [401, 408, 429].includes(status) || status > 500;
}

/** Changes how it stands with one. False when it isn't on its way from here. */
function change(id: string, now: Partial<Sending>): boolean {
  const { files } = useSending.getState();
  if (!files[id]) return false;
  useSending.setState({ files: { ...files, [id]: { ...files[id], ...now } } });
  tellTheRest();
  return true;
}

/** Those that wait their turn say the same as the ones before them, once none of these gets on. */
function tellTheRest(): void {
  const { files } = useSending.getState();
  const before = [...underWay].flatMap((id) => files[id] ?? []);
  const waits = before.length > 0 && before.every((each) => each.waits);
  const told = [...turns.keys()].flatMap((id) => {
    const each = files[id];
    return each && !underWay.has(id) && each.waits !== waits ? [[id, { ...each, waits }]] : [];
  });
  if (told.length === 0) return;
  useSending.setState({ files: { ...files, ...Object.fromEntries(told) } });
}

function done(id: string): void {
  const { [id]: sent, ...files } = useSending.getState().files;
  useSending.setState({ files });
  isSettled(id);
  turns.delete(id);
  pauses.delete(id);
  furthest.delete(id);
  // What shows it goes on showing it until the server's own is loaded.
  if (sent) setTimeout(() => URL.revokeObjectURL(sent.url), 60_000);
}

/** Waits that long, or until the connection is back. Nobody waits for one that `isOver`. */
function soon(ms: number, isOver: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const go = () => {
      clearTimeout(timer);
      for (const stop of stops) stop();
      resolve();
    };
    const timer = setTimeout(go, ms);
    const stops = [
      useConnection.subscribe(({ open }, before) => {
        if (open && !before.open) go();
      }),
      useSending.subscribe(() => {
        if (isOver()) go();
      }),
    ];
  });
}
