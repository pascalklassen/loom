// Sends the quick notes that wait on this device, one after the other as they were
// written, and tells the screen how they stand. Any window does it, of Loom or of the Quick
// note's page, as long as it shows: one at a time, by a Web Lock. One that gets hidden
// finishes the note under way. Should two send the same one all the same, Loom writes it once
// by its id, as it does when an answer was lost.
//
// What counts is what this device keeps at that moment (kept-notes.ts), not what a window
// has read before: another one may have sent a note, taken it back or given it another place.
// Whoever sends one or takes it back has its lock.
//
// One goes from this device only once Loom says that it is written, and its files are
// there. Whatever else comes back, it stays: while Loom isn't there or this device is signed
// out it is sent again later, and what Loom asks about it the person answers. One that
// Loom fails with holds up none of the others.

import {
  pageTitle,
  type Day,
  type QuickMisfit,
  type QuickNote,
  type QuickNoteAsks,
  type RowDatabase,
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
import { putIntoBox, takeWaitingFromBox } from "../save-quick-note.ts";
import { useQuickNote } from "../quick-note-store.ts";
import { withLines } from "../row-values.ts";
import {
  changeNote,
  filesOf,
  keepNote,
  letGoOfNote,
  onOtherWindows,
  tellOfSent,
  waitingNote,
  waitingNotes,
  type SentNote,
  type WaitingNote,
} from "./kept-notes.ts";
import type { LoomIs } from "./loom-there.ts";
import type { NotesServer } from "./notes-server.ts";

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
  /** What of a row doesn't fit its Database any more, of those held for that, by their ids. */
  misfits: Readonly<Record<string, readonly QuickMisfit[]>>;
  /** The files that are gone, of the notes held for that. */
  goneFiles: ReadonlySet<string>;
  /**
   * Those sent since the person last saved one, or was told of them: by this window, and in
   * the Quick note's page by any.
   */
  sent: readonly SentNote[];
  /** What Loom asks can wait: the person said "Later". */
  isPutOff: boolean;
}

export const useWaiting = create<Waiting>()(() => ({
  notes: [],
  loom: null,
  sending: null,
  held: {},
  misfits: {},
  goneFiles: new Set(),
  sent: [],
  isPutOff: false,
}));

/** Looks for Loom now, and sends what waits, if this window sends. */
let goOnNow = () => {};

const [firstWaitMs, longestWaitMs] = [2_000, 30_000];
const doesShow = () => document.visibilityState === "visible";
/** As long as one takes at the very most. A window that has the lock for longer is frozen. */
const longestTurnMs = 25_000;

/**
 * Sends them from this window for as long as it is there, and shows. `looksAlways`, as the
 * Quick note's page does, keeps looking for Loom with nothing to send too, to say how that
 * is, and hears of what other windows send.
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
    if (!doesShow()) return void readAgain();
    isGoing = true;
    const isAsked = looksAtHeld;
    looksAtHeld = false;
    try {
      const isAll = await sendAll(server, attachments, {
        looksAlways,
        looksAtHeld: isAsked,
        isOver: () => isOver || !doesShow(),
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
    if (!doesShow()) return;
    if (!isLeft && (loom === "awake" || !looksAlways)) return;
    timer = setTimeout(() => void go(), waitMs);
    waitMs = Math.min(waitMs * 2, longestWaitMs);
  };
  const goOn = () => {
    waitMs = firstWaitMs;
    void go();
  };

  const onVisible = () => {
    if (!doesShow()) return clearTimeout(timer);
    looksAtHeld = true;
    goOn();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", goOn);
  const stops = [
    onOtherWindows(goOn, (sent) => looksAlways && addSent(sent)),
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
  void emptyBox();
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

/** Takes what waits already out of the box, before anybody writes on in it. */
async function emptyBox(): Promise<void> {
  const { tried } = useQuickNote.getState();
  if (!tried) return;
  await alone(lockOf(tried.id), async () => {
    if (await waitingNote(tried.id)) takeWaitingFromBox(tried);
  });
}

/** Sends one somewhere else than it was written for: another Database, no date, or the day's note. */
export async function placeNote(
  { note: { id } }: WaitingNote,
  task: { database: Pick<TaskDatabase, "id" | "title">; due: Day | null } | null,
): Promise<void> {
  await changeNote(id, (now) => ({
    ...now,
    note: { ...now.note, task: task && { databaseId: task.database.id, due: task.due } },
    database: task && pageTitle(task.database),
  }));
  await readAgain();
  releaseNotes((each) => each === id);
}

/**
 * Sends a row into another Database, or to the day's note with null. What it asked for
 * there is this one's to ask, so what was filled in goes along in the row's text.
 */
export async function placeRow(
  { note: { id } }: WaitingNote,
  database: Pick<RowDatabase, "id" | "title"> | null,
): Promise<void> {
  await changeNote(id, (now) => {
    const { row, ...note } = now.note;
    return {
      ...now,
      note: {
        ...note,
        text: withLines(note.text, row?.values ?? []),
        ...(database ? { row: { databaseId: database.id, values: [] } } : {}),
      },
      database: database && pageTitle(database),
    };
  });
  await readAgain();
  releaseNotes((each) => each === id);
}

/** Sends a row with what doesn't fit its Database in its text. */
export async function putMisfitsIntoText({ note: { id } }: WaitingNote): Promise<void> {
  const misfits = new Set(useWaiting.getState().misfits[id]?.map(({ property }) => property));
  await changeNote(id, (now) => {
    const { row, text } = now.note;
    if (!row) return now;
    const [others, those] = [false, true].map((isMisfit) =>
      row.values.filter(({ property }) => misfits.has(property) === isMisfit),
    ) as [typeof row.values, typeof row.values];
    const note = { ...now.note, text: withLines(text, those), row: { ...row, values: others } };
    return { ...now, note };
  });
  await readAgain();
  releaseNotes((each) => each === id);
}

/** Sends one without the files that are gone. Nothing may be left of it: then it goes from here. */
export async function sendWithoutGone(waiting: WaitingNote): Promise<void> {
  const { note } = waiting;
  const files = filesLeft(note);
  if (note.text.trim() === "" && files.length === 0) await remove(waiting);
  else await changeNote(note.id, (now) => ({ ...now, note: { ...now.note, files } }));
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

/**
 * Puts one back into the box, to be written on there. One under way first gets its answer,
 * and stays gone if Loom has written it.
 */
export async function takeBackNote(id: string): Promise<void> {
  await alone(lockOf(id), async () => {
    const waiting = await waitingNote(id);
    if (!waiting || waiting.isWritten) return;
    const { note } = waiting;
    // First, so that a page that is killed now has it twice, and takes it out of the box again.
    putIntoBox(note, filesLeft(note));
    await Promise.all(note.files.map((file) => isKept(file.id)));
    await remove(waiting);
  });
  await readAgain();
}

async function remove(waiting: WaitingNote): Promise<void> {
  await letGoOfNote(waiting);
  for (const { id } of waiting.note.files) letGoFor(id, filesOf(waiting));
}

// ---------------------------------------------------------------- sending them

/** Nothing keeps one here any more that Loom has, or that was changed since. */
async function readAgain(): Promise<void> {
  const notes = await waitingNotes();
  useWaiting.setState((before) => {
    const isAsBefore = (id: string) => {
      const now = byId(notes, id);
      return now && !now.isWritten && isSame(now, byId(before.notes, id));
    };
    const held = Object.entries(before.held).filter(([id]) => isAsBefore(id));
    return { notes, held: Object.fromEntries(held) };
  });
}

const byId = (notes: readonly WaitingNote[], id: string) =>
  notes.find(({ note }) => note.id === id);

const isSame = (one: WaitingNote | undefined, other: WaitingNote | undefined): boolean =>
  JSON.stringify(one?.note) === JSON.stringify(other?.note);

const addSent = (note: SentNote): void =>
  useWaiting.setState(({ sent }) =>
    sent.some(({ id }) => id === note.id) ? {} : { sent: [...sent, note] },
  );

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
  await alone(allOfThem, async () => {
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
  for (const { note } of await waitingNotes()) {
    if (isOver()) return false;
    if (useWaiting.getState().held[note.id] && !looksAtHeld) continue;
    useWaiting.setState({ sending: note.id });
    let isThere = true;
    await alone(lockOf(note.id), async () => {
      const waiting = await waitingNote(note.id);
      if (!waiting || waiting.isWritten) return;
      try {
        await sendOne(server, attachments, waiting);
      } catch (error) {
        if (isRefusal(error)) return hold(waiting, "refused");
        // Loom may be gone again. If it failed with this one only, or didn't get done with it
        // in time, the others go, and this one is tried again after a while.
        const loom = isAboutThisOne(error) ? await server.isThere() : "asleep";
        if (loom === "awake") return;
        useWaiting.setState({ loom });
        isThere = false;
      }
    });
    if (!isThere) return false;
  }
  return true;
}

async function sendOne(
  server: NotesServer,
  attachments: AttachmentServer,
  waiting: WaitingNote,
): Promise<void> {
  const { note, database } = waiting;
  takeWaitingFromBox(note);
  // Those from before a reload are this window's again.
  await sendKeptNow(attachments);
  const goneFiles = await findGone(attachments, waiting);
  if (goneFiles.length > 0) {
    useWaiting.setState((state) => ({ goneFiles: new Set([...state.goneFiles, ...goneFiles]) }));
    return hold(waiting, "files-gone");
  }
  const answer = await server.write(note);
  if (answer.outcome === "asks") {
    const { asks, misfits = [] } = answer;
    useWaiting.setState((state) => ({ misfits: { ...state.misfits, [note.id]: misfits } }));
    return hold(waiting, asks);
  }
  // A page from before an update can't know what else a newer Loom may answer.
  if (answer.outcome !== "written") return hold(waiting, "refused");
  const { page, day } = answer;
  // Its files are the Page's from now on, which shows how far each is.
  for (const { id, name } of note.files) {
    const file = useSending.getState().files[id]?.file;
    if (file && page) sendAttachment(attachments, id, file, { pageId: page.id, name });
    letGoFor(id, filesOf(waiting));
  }
  const areLeft = page !== null && note.files.some(({ id }) => useSending.getState().files[id]);
  if (areLeft) await changeNote(note.id, (now) => ({ ...now, isWritten: true }));
  else await letGoOfNote(waiting);
  const sent: SentNote = { id: note.id, page, day, database };
  addSent(sent);
  tellOfSent(sent);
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

/** Keeps one here for what came of it as it was sent. Changed since, it is sent as it is now. */
async function hold(sent: WaitingNote, why: Held): Promise<void> {
  await readAgain();
  const { id } = sent.note;
  useWaiting.setState(({ notes, held }) =>
    isSame(byId(notes, id), sent) ? { held: { ...held, [id]: why } } : {},
  );
}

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

const allOfThem = "loom.quick-notes";
/** What a window has while it sends that one, or takes it back. */
const lockOf = (id: string) => `loom.quick-notes.${id}`;

/** Does `work` while no other window has that lock. One that is frozen by the phone doesn't hold it up for good. */
async function alone(lock: string, work: () => Promise<void>): Promise<void> {
  let mine: Promise<void> | undefined;
  const begin = () => (mine = work());
  const signal = AbortSignal.timeout(longestTurnMs);
  await navigator.locks.request(lock, { signal }, begin).catch(() => {});
  // Without the lock it still wouldn't be written twice, so it can be taken away.
  if (!mine) await navigator.locks.request(lock, { steal: true }, begin).catch(() => {});
  await mine;
}
