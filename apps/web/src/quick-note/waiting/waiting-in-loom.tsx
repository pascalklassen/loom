// Loom sends the quick notes that wait on this device too, once it is open: those that were
// saved from the phone's Quick note icon while the computer slept (../phone). It says what
// it sent, and asks where one goes whose place is gone.

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@loom/ui/components/dialog";
import { toast } from "@loom/ui/components/sonner";
import { useNavigate } from "@tanstack/react-router";
import { use, useEffect, useEffectEvent, useState } from "react";
import { AttachmentServerContext } from "../../attachments/attachment-server.ts";
import { pageLink } from "../../shell/links.ts";
import { NoteQuestion, useAsked } from "./note-question.tsx";
import { NotesServerContext } from "./notes-server.ts";
import { startSendingNotes, useWaiting } from "./send-waiting.ts";

const [saidSent, saidAsks] = ["quick-notes-sent", "quick-note-asks"];

export function WaitingInLoom() {
  const server = use(NotesServerContext);
  const attachments = use(AttachmentServerContext);
  useEffect(() => startSendingNotes(server, attachments), [server, attachments]);
  useSaysWhatWasSent();

  const asked = useAsked();
  const [isOpen, setIsOpen] = useState(false);
  const isAsking = asked !== null && !isOpen;
  useEffect(() => {
    if (!isAsking) return;
    toast("A quick note from this device needs a place", {
      id: saidAsks,
      duration: Infinity,
      action: { label: "Pick one", onClick: () => setIsOpen(true) },
    });
    return () => void toast.dismiss(saidAsks);
  }, [isAsking]);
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
  const sent = useWaiting((state) => state.sent);
  const say = useEffectEvent(() => {
    const [first] = sent;
    if (!first) return;
    const { page } = first;
    toast(
      sent.length === 1
        ? "A quick note that waited on this device is saved"
        : `${sent.length} quick notes that waited on this device are saved`,
      {
        id: saidSent,
        ...(sent.length === 1 && page
          ? { action: { label: "Open", onClick: () => void navigate(pageLink(page)) } }
          : {}),
      },
    );
  });
  useEffect(() => say(), [sent]);
}
