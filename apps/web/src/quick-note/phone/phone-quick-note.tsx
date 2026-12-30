// The Quick note box as a page of its own, behind its own icon on the phone, and nothing
// else of Loom. It opens while the computer is asleep too (worker.js). What is saved is
// kept on the phone first and sent from there, so Save never waits for the computer.

import { pageTitle, type Day, type Page } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { use, useEffect, useState, type ReactNode } from "react";
import { AttachmentServerContext } from "../../attachments/attachment-server.ts";
import { useToday } from "../../databases/database-query.ts";
import { useConnection } from "../../rpc/connection.ts";
import { spinnerAfterMs, useAfter } from "../../use-after.ts";
import { QuickNoteBox, Saved } from "../quick-note-box.tsx";
import { startAnew, type QuickPlaces } from "../quick-note-store.ts";
import { quickNoteKey, useComposerStore } from "../../chats/composer-store.ts";
import type { WriteQuickNote } from "../save-quick-note.ts";
import { taskDatabasesQuery } from "../task-databases-query.ts";
import type { LoomIs } from "../waiting/loom-there.ts";
import { NoteQuestion, useAsked } from "../waiting/note-question.tsx";
import { NotesServerContext } from "../waiting/notes-server.ts";
import { keepWaiting, startSendingNotes, useWaiting } from "../waiting/send-waiting.ts";
import { WaitingNotes } from "../waiting/waiting-notes.tsx";
import { askForAPromise, lookWhetherItKeeps, useDeviceKeeps } from "./device-keeps.ts";
import { forgetPlaces, keepLast, keepPlaces, useKeptPlaces } from "./kept-places.ts";
import { useNewPage } from "./new-page.ts";

export function PhoneQuickNote({ onOpen }: { onOpen: (page: Page) => void }) {
  const server = use(NotesServerContext);
  const attachments = use(AttachmentServerContext);
  const { keeps, mayBeRemoved } = useDeviceKeeps();
  const { sent, isPutOff, loom } = useWaiting();
  const isSignedOut = loom === "signed-out";
  const today = usePhonesToday();
  const places = usePlaces(loom, today);
  const asked = useAsked();
  const isWritten = useComposerStore(({ words, chips }) =>
    Boolean(words[quickNoteKey]?.trim() || chips[quickNoteKey]?.length),
  );

  useEffect(() => {
    startAnew();
    void lookWhetherItKeeps();
  }, []);
  useEffect(
    () => startSendingNotes(server, attachments, { looksAlways: true }),
    [server, attachments],
  );

  const write: WriteQuickNote = async (note) => {
    const { task, row } = note;
    const all = [...(places?.databases ?? []), ...(places?.rows.databases ?? [])];
    const database = all.find(({ id }) => id === (task ?? row)?.databaseId);
    if (await keepWaiting(attachments, note, database ? pageTitle(database) : null)) {
      keepLast(note);
      void askForAPromise();
      // One before it, with a photo say, may have found no room.
      if (keeps === false) void lookWhetherItKeeps();
      return { outcome: "waits" };
    }
    // It goes the ordinary way, and stays in the box until Loom has it.
    useDeviceKeeps.setState({ keeps: false });
    return server.write(note);
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-4 bg-background px-4 pt-4 pb-8 text-foreground">
      <h1 className="text-base font-medium text-strong">Quick note</h1>
      {keeps === false && (
        <Notice title="Nothing can wait on this phone">
          This browser keeps nothing for later, as in a private window or without room. What you
          save goes only while your computer is awake.
        </Notice>
      )}
      {isSignedOut && (
        <Notice title="This phone is signed out">
          What you save waits here until you sign in again. On your computer, open Loom's Settings,
          then Devices, and scan the code of “Open on another device”.
        </Notice>
      )}
      <QuickNoteBox
        places={places}
        today={today}
        write={write}
        onOpen={onOpen}
        heading="h2"
        autoFocus
      />
      {!isWritten && sent.length === 1 && (
        <Saved outcome={sent[0]!} today={today} onOpen={onOpen} />
      )}
      {!isWritten && sent.length > 1 && (
        <p role="status" className="px-1 text-row text-muted-foreground">
          {sent.length} saved to Loom
        </p>
      )}
      {asked && !isPutOff && (
        <NoteQuestion
          asked={asked}
          heading="h2"
          onLater={() => useWaiting.setState({ isPutOff: true })}
        />
      )}
      <WaitingNotes
        mayBeRemoved={mayBeRemoved}
        onAnswer={isPutOff ? () => useWaiting.setState({ isPutOff: false }) : undefined}
      />
      <NewPageNotice />
    </main>
  );
}

/** At the end, so that nothing moves under the person's fingers. */
function NewPageNotice() {
  const { waitsFor, open } = useNewPage();
  // One that opens in a moment needn't be said to wait.
  const isWaiting = useAfter(waitsFor !== null, spinnerAfterMs);
  if (!isWaiting) return null;
  return (
    <Notice
      title="A new version of Quick note is here"
      action={
        waitsFor === "person" && (
          <Button type="button" variant="outline" size="sm" onClick={open}>
            Open it now
          </Button>
        )
      }
    >
      {waitsFor === "person"
        ? "It opens the next time you come back to this page."
        : "Not all of what is on this page is kept yet. Leave this page open until it is."}
    </Notice>
  );
}

function Notice({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div role="status" className="flex flex-col gap-0.5 rounded-xl bg-muted px-3 py-2.5 text-row">
      <strong className="font-medium text-strong">{title}</strong>
      <p className="text-foreground">{children}</p>
      {action && <div className="flex pt-1.5">{action}</div>}
    </div>
  );
}

/**
 * Where a Task or a row can go: as Loom says it, or as it last did. Signed out, nothing here
 * knows it, nor on a phone that Loom never told: then all is a note, but for one that has
 * its Database already.
 */
function usePlaces(loom: LoomIs | null, today: Day) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ ...taskDatabasesQuery, enabled: loom !== "signed-out" });
  const places = useKeptPlaces((state) => state.places);
  useEffect(() => {
    if (loom === "signed-out") {
      forgetPlaces(today);
      // Nor does the page that stays open, once Loom is stopped after that.
      queryClient.removeQueries({ queryKey: taskDatabasesQuery.queryKey });
    } else if (loom === "awake" && data) keepPlaces(data);
  }, [data, loom, queryClient, today]);
  return places ?? (loom === "signed-out" || loom === "asleep" ? nowhere : undefined);
}
const nowhere: QuickPlaces = {
  databases: [],
  last: null,
  rows: { databases: [], last: null },
  areUnknown: true,
};

const dayOf = (now: Date): Day =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");

/**
 * The computer's day, or without that this phone's own, which is only there to say
 * "Today" and "Tomorrow" to: the day a note goes to is Loom's to tell.
 */
function usePhonesToday(): Day {
  const computers = useToday();
  const isConnected = useConnection((state) => state.open);
  const [phones, setPhones] = useState(() => dayOf(new Date(Date.now())));
  useEffect(() => {
    const timer = setInterval(() => setPhones(dayOf(new Date(Date.now()))), 10_000);
    return () => clearInterval(timer);
  }, []);
  return (isConnected && computers) || phones;
}
