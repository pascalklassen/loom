// The Attachments this device is still sending. They stand in their Page at once, by
// the hash of their content, and are sent a part at a time while the person goes on,
// also on another Page. What the connection cuts off goes on from where it was. Those in
// a Page, or of a message that waits for them, are kept on this device until they are there (kept-files.ts), so that closing
// Loom doesn't end it either: any window of it goes on.

import { create } from "zustand";
import { useConnection } from "../rpc/connection.ts";
import type { AttachmentServer } from "./attachment-server.ts";
import { keepFile, keptFiles, letGoOf, type KeptFile } from "./kept-files.ts";

export interface Sending {
  /** Shows it from this device, while it isn't on the server. */
  url: string;
  file: Blob;
  /** How many bytes have arrived. */
  sent: number;
  /** Whether Loom couldn't be reached with it, or with those it waits its turn behind. */
  waits: boolean;
}

export const useSending = create<{
  files: Readonly<Record<string, Sending>>;
  /** The names of those that this device has no room to keep, by id. */
  notKept: Readonly<Record<string, string>>;
}>()(() => ({ files: {}, notKept: {} }));

const partBytes = 1024 * 1024;
const [firstWaitMs, longestWaitMs] = [1000, 30_000];
/** So many go at a time; the others wait their turn. */
const lanes: Promise<void>[] = [Promise.resolve(), Promise.resolve()];
let nextLane = 0;
/** Those whose turn it is, by id. */
const underWay = new Set<string>();

/** Holds a file's lock, once no other window does, for as long as `work` takes: one of them sends it. */
const withLock = (id: string, work: () => Promise<void>) =>
  void navigator.locks.request(`loom.attachment.${id}`, work);
/** Tells the other windows of a file that is kept, so that one goes on when this is closed. */
const windows = new BroadcastChannel("loom.files-to-send");

/** Sends one, until it is there. With `keepAs`, its name, this device keeps it until then. */
export function sendAttachment(
  server: AttachmentServer,
  id: string,
  file: Blob,
  { keepAs }: { keepAs?: string } = {},
): void {
  if (keepAs !== undefined) {
    ofMessages.delete(id);
    keeping.set(id, keep({ id, name: keepAs, file }));
  }
  start(server, id, file);
}

/** Keeps one of a message that waits for it, until it is there, or taken off the message. */
export function keepForMessage(id: string, name: string): void {
  const sending = useSending.getState().files[id];
  if (!sending || keeping.has(id)) return;
  ofMessages.add(id);
  keeping.set(id, keep({ id, name, file: sending.file }));
}

/** Those that are kept only for a message of this window, by id. */
const ofMessages = new Set<string>();
/** Those that are kept, a Page's or a message's, by id, each until this device has it, so that it can let go of it later. */
const keeping = new Map<string, Promise<void>>();

async function keep(kept: KeptFile): Promise<void> {
  const { id, name } = kept;
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has none
  if (await keepFile(kept)) windows.postMessage(id);
  else if (useSending.getState().files[id]) {
    useSending.setState(({ notKept }) => ({ notKept: { ...notKept, [id]: name } }));
  }
}

function start(server: AttachmentServer, id: string, file: Blob): void {
  if (useSending.getState().files[id]) return;
  const sending = { url: URL.createObjectURL(file), file, sent: 0, waits: false };
  useSending.setState(({ files }) => ({ files: { ...files, [id]: sending } }));
  tellTheRest();
  withLock(id, async () => {
    const lane = nextLane;
    nextLane = (nextLane + 1) % lanes.length;
    // Another window may have sent it meanwhile. The server says so then.
    await (lanes[lane] = lanes[lane]!.then(() => sendInTurn(server, id)));
    const isKept = keeping.get(id);
    if (!isKept) return;
    await isKept;
    if (useSending.getState().files[id]) return;
    keeping.delete(id);
    ofMessages.delete(id);
    await letGoOf(id);
  });
}

/**
 * Goes on with what this device keeps: of windows that are gone, now, and of others as
 * soon as they add something.
 */
export function sendKeptFiles(server: AttachmentServer): () => void {
  const goOn = () => sendKeptNow(server);
  void goOn();
  const hear = () => void goOn();
  windows.addEventListener("message", hear);
  return () => windows.removeEventListener("message", hear);
}

/** The same once, with all that it keeps now. */
export async function sendKeptNow(server: AttachmentServer): Promise<void> {
  for (const { id, file } of await keptFiles()) {
    if (!keeping.has(id)) keeping.set(id, Promise.resolve());
    start(server, id, file);
  }
}

/** No longer sends one that was taken off a message, unless a Page has it too. */
export function stopSending(id: string): void {
  if (ofMessages.delete(id)) {
    const kept = keeping.get(id);
    keeping.delete(id);
    void kept?.then(() => letGoOf(id));
  }
  if (!keeping.has(id)) done(id);
}

/** Changes how it stands with one. False when nobody waits for it any more. */
function note(id: string, now: Partial<Sending>): boolean {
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
  const rest = Object.entries(files).filter(
    ([id, each]) => !underWay.has(id) && each.waits !== waits,
  );
  if (rest.length === 0) return;
  const told = Object.fromEntries(rest.map(([id, each]) => [id, { ...each, waits }]));
  useSending.setState({ files: { ...files, ...told } });
}

async function sendInTurn(server: AttachmentServer, id: string): Promise<void> {
  underWay.add(id);
  await untilThere(server, id);
  underWay.delete(id);
  tellTheRest();
}

async function untilThere(server: AttachmentServer, id: string): Promise<void> {
  let waitMs = firstWaitMs;
  for (;;) {
    const sending = useSending.getState().files[id];
    if (!sending) return;
    const { file } = sending;
    try {
      let { have, here } = await server.begin(id, file.size);
      while (!here) {
        if (!note(id, { sent: have, waits: false })) return;
        const at = have;
        ({ have, here } = await server.send(id, file.size, at, file.slice(at, at + partBytes)));
        if (!here && have === at) throw new Error("Nothing of it arrived");
        waitMs = firstWaitMs;
      }
      done(id);
      return;
    } catch {
      if (!note(id, { waits: true })) return;
      await soon(waitMs);
      waitMs = Math.min(waitMs * 2, longestWaitMs);
    }
  }
}

function done(id: string): void {
  const { [id]: sent, ...files } = useSending.getState().files;
  const { [id]: _name, ...notKept } = useSending.getState().notKept;
  useSending.setState({ files, notKept });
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
