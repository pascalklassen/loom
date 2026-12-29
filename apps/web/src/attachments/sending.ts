// The Attachments this device is still sending. They stand in their Page at once, by
// the hash of their content, and are sent a part at a time while the person goes on,
// also on another Page. What the connection cuts off goes on from where it was. They
// are kept in memory, so closing Loom ends it.

import { create } from "zustand";
import { useConnection } from "../rpc/connection.ts";
import type { AttachmentServer } from "./attachment-server.ts";

export interface Sending {
  /** Shows it from this device, while it isn't on the server. */
  url: string;
  file: Blob;
  /** How many bytes have arrived. */
  sent: number;
  /** Whether the last try failed, so that it waits for the next. */
  waits: boolean;
}

export const useSending = create<{ files: Readonly<Record<string, Sending>> }>()(() => ({
  files: {},
}));

const partBytes = 1024 * 1024;
const [firstWaitMs, longestWaitMs] = [1000, 30_000];
/** So many go at a time; the others wait their turn. */
const lanes: Promise<void>[] = [Promise.resolve(), Promise.resolve()];
let nextLane = 0;

/** Sends one, until it is there. */
export function sendAttachment(server: AttachmentServer, id: string, file: Blob): void {
  if (useSending.getState().files[id]) return;
  const sending = { url: URL.createObjectURL(file), file, sent: 0, waits: false };
  useSending.setState(({ files }) => ({ files: { ...files, [id]: sending } }));
  const lane = nextLane;
  nextLane = (nextLane + 1) % lanes.length;
  lanes[lane] = lanes[lane]!.then(() => untilThere(server, id));
}

/** Changes how it stands with one. False when nobody waits for it any more. */
function note(id: string, now: Partial<Sending>): boolean {
  const { files } = useSending.getState();
  if (!files[id]) return false;
  useSending.setState({ files: { ...files, [id]: { ...files[id], ...now } } });
  return true;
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
  useSending.setState({ files });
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
