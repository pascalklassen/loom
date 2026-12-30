// Loom sends the quick notes that wait on this device too, once it is open: those that were
// saved from the phone's Quick note icon while the computer slept (../phone). It says what
// it sent, and asks where one goes whose place is gone.

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@loom/ui/components/dialog";
import { toast } from "@loom/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { use, useEffect, useEffectEvent, useState } from "react";
import { AttachmentServerContext } from "../../attachments/attachment-server.ts";
import { addMade } from "../../live/live-query.ts";
import { pagesQuery } from "../../pages/pages-query.ts";
import { pageLink } from "../../shell/links.ts";
import { NoteQuestion, useAsked } from "./note-question.tsx";
import { NotesServerContext } from "./notes-server.ts";
import { startSendingNotes, useWaiting } from "./send-waiting.ts";

const saidSent = "quick-notes-sent";

export function WaitingInLoom() {
  const server = use(NotesServerContext);
  const attachments = use(AttachmentServerContext);
  useEffect(() => startSendingNotes(server, attachments), [server, attachments]);
  useSaysWhatWasSent();

  const asked = useAsked();
  const [isOpen, setIsOpen] = useState(false);
  const isAsking = asked !== null && !isOpen;
  const isMisfit = asked?.asks === "values";
  useEffect(() => {
    if (!isAsking) return;
    // Each time another one: put off at once, the same one would go with the one that is leaving.
    const [words, label] = isMisfit
      ? ["Not all of a quick note from this device fits", "Look at it"]
      : ["A quick note from this device needs a place", "Pick one"];
    const action = { label, onClick: () => setIsOpen(true) };
    const says = toast(words, { duration: Infinity, action });
    return () => void toast.dismiss(says);
  }, [isAsking, isMisfit]);
  // The last one is answered: the next time it is asked for anew.
  if (isOpen && !asked) setIsOpen(false);

  return (
    <Dialog open={isOpen && asked !== null} onOpenChange={setIsOpen}>
      <DialogContent aria-describedby={undefined} className="max-h-[80svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Quick note</DialogTitle>
        </DialogHeader>
        {asked && <NoteQuestion asked={asked} onLater={() => setIsOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function useSaysWhatWasSent(): void {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { sent, sending } = useWaiting();
  const say = useEffectEvent(() => {
    const [first] = sent;
    if (!first) return;
    const { page } = first;
    // It opens at once, though Loom may have made it just now.
    if (page) addMade(queryClient, pagesQuery, page);
    toast(
      sent.length === 1
        ? "A quick note that waited on this device is saved"
        : `${sent.length} quick notes that waited on this device are saved`,
      {
        id: saidSent,
        // With several, the way to one goes from what is shown already.
        action:
          sent.length === 1 && page
            ? { label: "Open", onClick: () => void navigate(pageLink(page)) }
            : undefined,
      },
    );
  });
  // Once, when all that can go has gone.
  const isDone = sending === null && sent.length > 0;
  useEffect(() => {
    if (!isDone) return;
    say();
    useWaiting.setState({ sent: [] });
  }, [isDone]);
}
