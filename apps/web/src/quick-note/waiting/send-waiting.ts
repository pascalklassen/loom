// Sends the quick notes that wait on this device, one after the other as they were
// written, and tells the screen how they stand. Any window does it, of Loom or of the Quick
// note's page, as long as it shows: one at a time, by a Web Lock. Should two send the same
// one all the same, Loom writes it once by its id, as it does when an answer was lost.
//
// One goes from this device only once Loom says that it is written, and its files are
// there. Whatever else comes back, it stays: while Loom isn't there or this device is signed
// out it is sent again later, and what Loom asks about it the person answers.

import {
  pageTitle,
  type Day,
  type Page,
  type QuickNote,
  type QuickNoteAsks,
  type TaskDatabase,
} from "@loom/contract";
import { create } from "zustand";
import type { AttachmentServer } from "../../attachments/attachment-server.ts";
import {
  blockGoes,
  hasLeft,
  isKept,
  sendAttachment,
  sendKeptNow,
  useSending,
} from "../../attachments/sending.ts";
import { useConnection } from "../../rpc/connection.ts";
import {
  filesOf,
  keepNote,
  letGoOfNote,
  onOtherWindows,
  waitingNotes,
  type WaitingNote,
} from "./kept-notes.ts";
import type { LoomIs } from "./loom-there.ts";
import type { NotesServer } from "./notes-server.ts";

/** One that this window has sent, for the line that says so. */
export interface SentNote {
  id: string;
  /** The day's note, or the Task; null when that is gone already. */
  page: Page | null;
  /** The day it went to; null for a Task. */
  day: Day | null;
  database: string | null;
}

/** What keeps one here that Loom answered: it asks something first, or it doesn't take it as it is. */
export type Held = QuickNoteAsks | "refused";

interface Waiting {
  /** All that this device keeps, in the order they were written. */
  notes: readonly WaitingNote[];
  /** As of the last time Loom was looked for; null before. */
  loom: LoomIs | null;
  /** The one being sent. */
  sending: string | null;
  /** What Loom said of each that it didn't write, by its id. */
  held: Readonly<Record<string, Held>>;
  /** Those sent since the person last saved one, or was told of them. */
  sent: readonly SentNote[];
  /** What Loom asks can wait: the person said "Later". */
  isPutOff: boolean;
}

export const useWaiting = create<Waiting>()(() => ({
  notes: [],
  loom: null,
  sending: null,
  held: {},
  sent: [],
  isPutOff: false,
}));

/** Looks for Loom now, and sends what waits, if this window sends. */
let goOnNow = () => {};

const [firstWaitMs, longestWaitMs] = [2_000, 30_000];
/** As long as one takes at the very most. A window that has the lock for longer is frozen. */
const longestTurnMs = 25_000;

/**
 * Sends them from this window for as long as it is there. `looksAlways` keeps looking for
 * Loom with nothing to send too, to say how that is.
 */
export function startSendingNotes(
  server: NotesServer,
  attachments: AttachmentServer,
  { looksAlways = false } = {},
): () => void {
  let isOver = false;
  let isGoing = false;
  let isAskedAgain = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitMs = firstWaitMs;

  const go = async (): Promise<void> => {
    clearTimeout(timer);
    if (isGoing) {
      isAskedAgain = true;
      return;
    }
    isGoing = true;
    try {
      await sendAll(server, attachments, looksAlways, () => isOver);
    } finally {
      isGoing = false;
    }
    if (isOver) return;
    if (isAskedAgain) {
      isAskedAgain = false;
      return void go();
    }
    const { notes, held, loom } = useWaiting.getState();
    const isLeft = notes.some(({ note, isWritten }) => !isWritten && !held[note.id]);
    if (document.visibilityState !== "visible") return;
    if (!isLeft && (loom === "awake" || !looksAlways)) return;
    timer = setTimeout(() => void go(), waitMs);
    waitMs = Math.min(waitMs * 2, longestWaitMs);
  };
  const goOn = () => {
    waitMs = firstWaitMs;
    void go();
  };

  const onVisible = () => {
    if (document.visibilityState === "visible") goOn();
    else clearTimeout(timer);
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", goOn);
  const stops = [
    onOtherWindows(goOn),
    useConnection.subscribe(({ open }, before) => {
      if (open !== before.open) goOn();
    }),
    // A file has arrived: what waited only for it goes.
    useSending.subscribe(({ files }, before) => {
      if (files !== before.files && Object.keys(before.files).some((id) => !files[id])) {
        void letGoOfArrived();
      }
    }),
  ];
  goOnNow = goOn;
  goOn();
  return () => {
    isOver = true;
    if (goOnNow === goOn) goOnNow = () => {};
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", goOn);
    for (const stop of stops) stop();
  };
}

// ---------------------------------------------------------------- keeping one

/**
 * Keeps one on this device, with its files, before anybody is told that it waits there.
 * False when that can't be: then nothing of it is kept.
 */
export async function keepWaiting(
  attachments: AttachmentServer,
  note: QuickNote,
  database: string | null,
): Promise<boolean> {
  const waiting: WaitingNote = { note, database, isWritten: false };
  const place = filesOf(waiting);
  // Those from before a reload are this window's again.
  await sendKeptNow(attachments);
  const { files } = useSending.getState();
  // One that isn't on its way from here is there already.
  const onTheirWay = note.files.filter(({ id }) => files[id]);
  for (const { id, name } of onTheirWay) {
    sendAttachment(attachments, id, files[id]!.file, { pageId: place, name });
  }
  try {
    const areKept = await Promise.all(onTheirWay.map(({ id }) => isKept(id)));
    if (areKept.includes(false)) throw new Error("No room for its files");
    await keepNote(waiting);
  } catch {
    for (const { id } of onTheirWay) blockGoes(id, place);
    return false;
  }
  useWaiting.setState({ sent: [], isPutOff: false });
  await readAgain();
  goOnNow();
  return true;
}

/** Sends one somewhere else than it was written for: another Database, no date, or the day's note. */
export async function placeNote(
  waiting: WaitingNote,
  task: { database: Pick<TaskDatabase, "id" | "title">; due: Day | null } | null,
): Promise<void> {
  await keepNote({
    ...waiting,
    note: { ...waiting.note, task: task && { databaseId: task.database.id, due: task.due } },
    database: task && pageTitle(task.database),
  });
  await readAgain();
  releaseNotes((id) => id === waiting.note.id);
}

/** What kept these here is settled, so they are sent again. */
export function releaseNotes(which: (id: string, held: Held) => boolean): void {
  const held = Object.entries(useWaiting.getState().held).filter(([id, why]) => !which(id, why));
  useWaiting.setState({ held: Object.fromEntries(held) });
  goOnNow();
}

/** Lets go of one that the person has taken back, with what it brought. */
export async function takeBackNote(waiting: WaitingNote): Promise<void> {
  await letGoOfNote(waiting);
  for (const { id } of waiting.note.files) blockGoes(id, filesOf(waiting));
  await readAgain();
}

// ---------------------------------------------------------------- sending them

async function readAgain(): Promise<void> {
  useWaiting.setState({ notes: await waitingNotes() });
}

async function sendAll(
  server: NotesServer,
  attachments: AttachmentServer,
  looksAlways: boolean,
  isOver: () => boolean,
): Promise<void> {
  await readAgain();
  const { notes } = useWaiting.getState();
  if (isOver() || (notes.length === 0 && !looksAlways)) return;
  const loom = await server.isThere();
  useWaiting.setState({ loom });
  if (loom !== "awake" || notes.length === 0) return;
  await alone(async () => {
    // Another window may have sent some of them meanwhile.
    for (const waiting of await waitingNotes()) {
      if (isOver()) return;
      const { note, isWritten } = waiting;
      if (isWritten || useWaiting.getState().held[note.id]) continue;
      useWaiting.setState({ sending: note.id });
      try {
        await sendOne(server, attachments, waiting);
      } catch (error) {
        if (isRefusal(error)) hold(note.id, "refused");
        else {
          // It is gone again, or has something in its way: the next look says more.
          useWaiting.setState({ loom: "asleep" });
          return;
        }
      } finally {
        useWaiting.setState({ sending: null });
      }
    }
  });
  await letGoOfArrived();
  await readAgain();
}

async function sendOne(
  server: NotesServer,
  attachments: AttachmentServer,
  waiting: WaitingNote,
): Promise<void> {
  const { note, database } = waiting;
  const answer = await server.write(note);
  if (answer.outcome === "asks") return hold(note.id, answer.asks);
  // A page from before an update can't know what else a newer Loom may answer.
  if (answer.outcome !== "written") return hold(note.id, "refused");
  const { page, day } = answer;
  // Its files are the Page's from now on, which shows how far each is.
  await sendKeptNow(attachments);
  for (const { id, name } of note.files) {
    const file = useSending.getState().files[id]?.file;
    if (file && page) sendAttachment(attachments, id, file, { pageId: page.id, name });
    blockGoes(id, filesOf(waiting));
  }
  const areLeft = page !== null && note.files.some(({ id }) => useSending.getState().files[id]);
  if (areLeft) await keepNote({ ...waiting, isWritten: true });
  else await letGoOfNote(waiting);
  const sent: SentNote = { id: note.id, page, day, database };
  useWaiting.setState((state) => ({ sent: [...state.sent, sent] }));
  await readAgain();
}

const hold = (id: string, why: Held) =>
  useWaiting.setState(({ held }) => ({ held: { ...held, [id]: why } }));

/** Loom read it and won't have it, as a newer one may not have what an older page sends. */
function isRefusal(error: unknown): boolean {
  const { status } = error as { status?: number };
  return status === 400 || status === 413 || status === 422;
}

/** Those that are written, and whose files are there by now. */
async function letGoOfArrived(): Promise<void> {
  for (const waiting of await waitingNotes()) {
    if (!waiting.isWritten) continue;
    const { files } = waiting.note;
    // What is still being sent is heard of once it is there.
    if (files.some(({ id }) => useSending.getState().files[id])) continue;
    const haveLeft = await Promise.all(files.map(({ id }) => hasLeft(id)));
    if (haveLeft.includes(false)) continue;
    await letGoOfNote(waiting);
    await readAgain();
  }
}

const lock = "loom.quick-notes";

/** Does `work` while no other window does. One that is frozen by the phone doesn't hold it up for good. */
async function alone(work: () => Promise<void>): Promise<void> {
  let isMine = false;
  const mine = () => {
    isMine = true;
    return work();
  };
  const signal = AbortSignal.timeout(longestTurnMs);
  await navigator.locks.request(lock, { signal }, mine).catch(async () => {
    // Without the lock it still wouldn't be written twice, so it can be taken away.
    if (!isMine) await navigator.locks.request(lock, { steal: true }, mine).catch(() => {});
  });
}
