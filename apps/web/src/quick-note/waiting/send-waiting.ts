// Sends the quick notes that wait on this device, one after the other as they were
// written, and tells the screen how they stand. Any window does it, of Loom or of the Quick
// note's page, as long as it shows: one at a time, by a Web Lock. Should two send the same
// one all the same, Loom writes it once by its id, as it does when an answer was lost.
//
// One goes from this device only once Loom says that it is written, and its files are
// there. Whatever else comes back, it stays: while Loom isn't there or this device is signed
// out it is sent again later, and what Loom asks about it the person answers. One that
// Loom fails with holds up none of the others.

import {
  pageTitle,
  type Day,
  type Page,
  type QuickNote,
  type QuickNoteAsks,
  type TaskDatabase,
} from "@loom/contract";
import { ORPCError } from "@orpc/client";
import { create } from "zustand";
import type { AttachmentServer } from "../../attachments/attachment-server.ts";
import { keptFile } from "../../attachments/kept-files.ts";
import {
  hasLeft,
  holdFor,
  isKept,
  letGoFor,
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

/**
 * What keeps one here with Loom there: it asks something first, it doesn't take it as it
 * is, or a file of it is neither here nor there any more.
 */
export type Held = QuickNoteAsks | "refused" | "files-gone";

interface Waiting {
  /** All that this device keeps, in the order they were written. */
  notes: readonly WaitingNote[];
  /** As of the last time Loom was looked for; null before. */
  loom: LoomIs | null;
  /** The one being sent. */
  sending: string | null;
  /** What keeps each that Loom didn't write, by its id. */
  held: Readonly<Record<string, Held>>;
  /** The files that are gone, of the notes held for that. */
  goneFiles: ReadonlySet<string>;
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
  goneFiles: new Set(),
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
  /** What keeps one here may have been settled in Loom, or on another device. */
  let looksAtHeld = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitMs = firstWaitMs;

  const go = async (): Promise<void> => {
    clearTimeout(timer);
    if (isGoing) {
      isAskedAgain = true;
      return;
    }
    isGoing = true;
    const isAsked = looksAtHeld;
    looksAtHeld = false;
    try {
      const isAll = await sendAll(server, attachments, {
        looksAlways,
        looksAtHeld: isAsked,
        isOver: () => isOver,
      });
      looksAtHeld ||= isAsked && !isAll;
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
    if (document.visibilityState !== "visible") return clearTimeout(timer);
    looksAtHeld = true;
    goOn();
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
  // One that isn't on its way from here should be there already: `sendOne` looks whether it is.
  for (const { id, name } of note.files) {
    if (files[id]) sendAttachment(attachments, id, files[id].file, { pageId: place, name });
    else holdFor(id, name, place);
  }
  try {
    const areKept = await Promise.all(note.files.map(({ id }) => isKept(id)));
    if (areKept.includes(false)) throw new Error("No room for its files");
    await keepNote(waiting);
  } catch {
    for (const { id } of note.files) letGoFor(id, place);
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

/** Sends one without the files that are gone. Nothing may be left of it: then it goes from here. */
export async function sendWithoutGone(waiting: WaitingNote): Promise<void> {
  const { note } = waiting;
  const files = filesLeft(note);
  if (note.text.trim() === "" && files.length === 0) return takeBackNote(waiting);
  await keepNote({ ...waiting, note: { ...note, files } });
  await readAgain();
  releaseNotes((id) => id === note.id);
}

/** Those of one that aren't gone, as far as this window knows. */
export function filesLeft({ files }: QuickNote): QuickNote["files"] {
  const { goneFiles } = useWaiting.getState();
  return files.filter(({ id }) => !goneFiles.has(id));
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
  for (const { id } of waiting.note.files) letGoFor(id, filesOf(waiting));
  await readAgain();
}

// ---------------------------------------------------------------- sending them

async function readAgain(): Promise<void> {
  useWaiting.setState({ notes: await waitingNotes() });
}

/** Sends all that can go now. False when Loom wasn't there, or not until the end. */
async function sendAll(
  server: NotesServer,
  attachments: AttachmentServer,
  {
    looksAlways,
    looksAtHeld,
    isOver,
  }: { looksAlways: boolean; looksAtHeld: boolean; isOver: () => boolean },
): Promise<boolean> {
  await readAgain();
  const { notes } = useWaiting.getState();
  if (isOver() || (notes.length === 0 && !looksAlways)) return false;
  const loom = await server.isThere();
  useWaiting.setState({ loom });
  if (loom !== "awake" || notes.length === 0) return false;
  let isAll = false;
  await alone(async () => {
    try {
      isAll = await sendEach(server, attachments, looksAtHeld, isOver);
    } finally {
      useWaiting.setState({ sending: null });
    }
  });
  await letGoOfArrived();
  await readAgain();
  return isAll;
}

async function sendEach(
  server: NotesServer,
  attachments: AttachmentServer,
  looksAtHeld: boolean,
  isOver: () => boolean,
): Promise<boolean> {
  // Another window may have sent some of them meanwhile.
  for (const waiting of await waitingNotes()) {
    if (isOver()) return false;
    const { note, isWritten } = waiting;
    if (isWritten || (useWaiting.getState().held[note.id] && !looksAtHeld)) continue;
    useWaiting.setState({ sending: note.id });
    try {
      await sendOne(server, attachments, waiting);
    } catch (error) {
      if (isRefusal(error)) {
        hold(note.id, "refused");
        continue;
      }
      // Loom may be gone again. If it failed with this one only, or didn't get done with it
      // in time, the others go, and this one is tried again after a while.
      const loom = isAboutThisOne(error) ? await server.isThere() : "asleep";
      if (loom === "awake") continue;
      useWaiting.setState({ loom });
      return false;
    }
  }
  return true;
}

async function sendOne(
  server: NotesServer,
  attachments: AttachmentServer,
  waiting: WaitingNote,
): Promise<void> {
  const { note, database } = waiting;
  // Those from before a reload are this window's again.
  await sendKeptNow(attachments);
  const goneFiles = await findGone(attachments, waiting);
  if (goneFiles.length > 0) {
    useWaiting.setState((state) => ({ goneFiles: new Set([...state.goneFiles, ...goneFiles]) }));
    return hold(note.id, "files-gone");
  }
  const answer = await server.write(note);
  if (answer.outcome === "asks") return hold(note.id, answer.asks);
  // A page from before an update can't know what else a newer Loom may answer.
  if (answer.outcome !== "written") return hold(note.id, "refused");
  letGo(note.id);
  const { page, day } = answer;
  // Its files are the Page's from now on, which shows how far each is.
  for (const { id, name } of note.files) {
    const file = useSending.getState().files[id]?.file;
    if (file && page) sendAttachment(attachments, id, file, { pageId: page.id, name });
    letGoFor(id, filesOf(waiting));
  }
  const areLeft = page !== null && note.files.some(({ id }) => useSending.getState().files[id]);
  if (areLeft) await keepNote({ ...waiting, isWritten: true });
  else await letGoOfNote(waiting);
  const sent: SentNote = { id: note.id, page, day, database };
  useWaiting.setState((state) => ({ sent: [...state.sent, sent] }));
  await readAgain();
}

/** The time Loom has to say which files it has. */
const statesMs = 10_000;

/**
 * The files of one that are neither on this device nor with Loom. Loom may have cleaned one
 * up that arrived long ago, as nothing there held it: then it is sent from here once more.
 */
async function findGone(attachments: AttachmentServer, waiting: WaitingNote): Promise<string[]> {
  const { files } = useSending.getState();
  const others = waiting.note.files.filter(({ id }) => !files[id]);
  if (others.length === 0) return [];
  const states = await attachments.states(
    others.map(({ id }) => id),
    AbortSignal.timeout(statesMs),
  );
  const there = new Set(states.flatMap(({ id, state }) => (state === "here" ? [id] : [])));
  const gone: string[] = [];
  for (const { id, name } of others) {
    if (there.has(id)) continue;
    const file = (await keptFile(id))?.file;
    if (file) sendAttachment(attachments, id, file, { pageId: filesOf(waiting), name });
    else gone.push(id);
  }
  return gone;
}

/** Nothing keeps it here any more. */
const letGo = (note: string) =>
  useWaiting.setState(({ held: { [note]: _was, ...held } }) => ({ held }));

const hold = (id: string, why: Held) =>
  useWaiting.setState(({ held }) => ({ held: { ...held, [id]: why } }));

/**
 * Loom read it and won't have it, as a newer one may not have what an older page sends. What
 * stands before Loom, a proxy say, may answer with the same numbers, but not in Loom's words:
 * oRPC then hands on what it was sent, as `body`.
 */
export function isRefusal(error: unknown): boolean {
  if (!(error instanceof ORPCError) || ![400, 413, 422].includes(error.status)) return false;
  const data = error.data as { body?: unknown; headers?: unknown } | undefined;
  return !(data?.headers && "body" in data);
}

/** Something answered, or Loom didn't in time: without a connection `fetch` throws a TypeError. */
const isAboutThisOne = (error: unknown): boolean => !(error instanceof TypeError);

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
