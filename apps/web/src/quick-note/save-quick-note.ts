// Saving the quick note that is written. It stays in its box until it is written, and
// what can't be is said there, beside its words.

import {
  maxQuickNoteWords,
  pageTitle,
  type Page,
  type QuickNote,
  type QuickNoteAnswer,
  type TaskDatabase,
} from "@loom/contract";
import type { AttachmentServer } from "../attachments/attachment-server.ts";
import { sendAttachment, stopSending, useSending } from "../attachments/sending.ts";
import { quickNoteKey, useComposerStore } from "../chats/composer-store.ts";
import { whyFailed } from "../failure.ts";
import { hasSomething, takeKept, useQuickNote, writtenNow } from "./quick-note-store.ts";

/**
 * Writes one, once however often it is sent. Throws when that failed. It `waits` when this
 * device has taken it, files included, and sends it by itself.
 */
export type WriteQuickNote = (note: QuickNote) => Promise<QuickNoteAnswer | { outcome: "waits" }>;

/**
 * A server can hang with its connection open: then the words are the person's again.
 * They may be written already, and go as the same note once more as long as they stay.
 */
const answerMs = 15_000;

function inTime<Answer>(answer: Promise<Answer>): Promise<Answer> {
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => late.reject(new Error("Loom doesn't answer")), answerMs);
  return Promise.race([answer, late.promise]).finally(() => clearTimeout(timer));
}

/** Saves what is written, as a Task in `database` or else as a note. */
export async function saveQuickNote(
  server: AttachmentServer,
  write: WriteQuickNote,
  /** Its title is null where this device may not name it. */
  database: (Pick<TaskDatabase, "id" | "hasDueDate"> & { title: string | null }) | null,
): Promise<void> {
  const { saving, databaseId, due } = useQuickNote.getState();
  const written = writtenNow();
  if (saving || !hasSomething(written)) return;
  if (written.text.length > maxQuickNoteWords) {
    const most = maxQuickNoteWords.toLocaleString("en");
    const why = `a quick note takes ${most} characters at most, a Page more`;
    useQuickNote.setState({ outcome: { kind: "failed", why } });
    return;
  }
  const task = database && { databaseId: database.id, due: database.hasDueDate ? due : null };
  const note = asNote({ ...written, task });
  useQuickNote.setState({ tried: note, saving: true, outcome: null });
  try {
    const answer = await inTime(write(note));
    const known = database?.title ?? null;
    const title = known === null ? null : pageTitle({ title: known });
    if (answer.outcome === "asks") {
      const { asks } = answer;
      useQuickNote.setState({ outcome: { kind: "asks", asks, database: title } });
      return;
    }
    if (answer.outcome === "waits") for (const { id } of note.files) stopSending(id);
    else handOver(server, note.files, answer.page);
    // What was written in another window or added meanwhile is the next one's.
    takeKept();
    takeFromBox(note, { databaseId, due });
    useQuickNote.setState({
      outcome:
        answer.outcome === "waits"
          ? { kind: "waits" }
          : { kind: "saved", page: answer.page, day: answer.day, database: title },
    });
  } catch (error) {
    useQuickNote.setState({ outcome: { kind: "failed", why: whyFailed(error) } });
  } finally {
    useQuickNote.setState({ saving: false });
  }
}

/** Takes one that was saved out of the box, with where it went and when it is due, as those were picked. */
function takeFromBox(
  note: QuickNote,
  { databaseId, due }: Pick<ReturnType<typeof useQuickNote.getState>, "databaseId" | "due">,
): void {
  const { setWords, removeChip } = useComposerStore.getState();
  setWords(quickNoteKey, without(note.text, writtenNow().text));
  for (const file of note.files) removeChip(quickNoteKey, { kind: "attachment", ...file });
  const now = useQuickNote.getState();
  useQuickNote.setState({
    // Its Database is the last one now.
    databaseId: now.databaseId === databaseId ? null : now.databaseId,
    due: now.due === due ? null : now.due,
    tried: now.tried?.id === note.id ? null : now.tried,
  });
}

/** The box holds one that waits on this device already: its page was killed between the two. */
export function takeWaitingFromBox(note: QuickNote): void {
  takeKept();
  const now = useQuickNote.getState();
  if (!now.saving && now.tried?.id === note.id) takeFromBox(note, now);
}

/**
 * Puts one that waited back into the box, with these of its files, before what stands
 * there. The box knows it by its id: unchanged it goes as the same note again.
 */
export function putIntoBox(note: QuickNote, files: QuickNote["files"]): void {
  takeKept();
  const there = writtenNow();
  const { task } = note;
  useQuickNote.setState({
    tried: note,
    // What is written there has a place of its own.
    ...(hasSomething(there)
      ? {}
      : { isTask: task !== null, databaseId: task?.databaseId ?? null, due: task?.due ?? null }),
  });
  useComposerStore.getState().restore(quickNoteKey, {
    words: note.text,
    chips: files
      .filter(({ id }) => !there.files.some((file) => file.id === id))
      .map((file) => ({ kind: "attachment", ...file })),
  });
}

/** What stands before or after the words that were sent; all of it where they were changed. */
function without(sent: string, now: string): string {
  const [before, after] = [now.slice(0, now.length - sent.length), now.slice(sent.length)];
  if (now.startsWith(sent) && /^(\s|$)/.test(after)) return after.trimStart();
  if (now.endsWith(sent) && /\s$/.test(before)) return before.trimEnd();
  return now;
}

/** The same one as the last time, where nothing in it has changed since. */
function asNote(content: Pick<QuickNote, "text" | "files" | "task">): QuickNote {
  const { tried } = useQuickNote.getState();
  const inWords = ({ text, files, task }: typeof content) =>
    JSON.stringify([text, files.map(({ id }) => id), task?.databaseId, task?.due]);
  if (tried && inWords(tried) === inWords(content)) return tried;
  return { id: crypto.randomUUID(), writtenAt: Date.now(), ...content };
}

/** Files that are still on their way are the Page's from now on, which shows how far each is. */
function handOver(server: AttachmentServer, files: QuickNote["files"], page: Page | null): void {
  for (const { id, name } of files) {
    const sending = useSending.getState().files[id];
    if (sending && page) sendAttachment(server, id, sending.file, { pageId: page.id, name });
    stopSending(id);
  }
}
