// The Quick note box over any page: from the pencil on Home and from Search. Esc closes
// it and keeps what is written.

import { t } from "@loom/language";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@loom/ui/components/dialog";
import { toast } from "@loom/ui/components/sonner";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { pageLink } from "../shell/links.ts";
import { openQuickNote, useQuickNote } from "./quick-note-store.ts";
import { QuickNote } from "./quick-note.tsx";

const close = () => useQuickNote.setState({ open: false });

export function QuickNoteDialog() {
  const open = useQuickNote((state) => state.open);
  const navigate = useNavigate();
  const opens = useRef(false);
  useSaysWhatFailed(open);
  return (
    <Dialog open={open} onOpenChange={(next) => next || close()}>
      <DialogContent
        aria-describedby={undefined}
        // Its top stays where it is as it grows, and a phone's keyboard has the room below.
        className="top-1/5 bottom-auto max-h-[calc(80svh-1rem)] overflow-y-auto sm:max-w-lg max-md:top-4 max-md:max-h-[calc(100dvh-2rem)]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!opens.current) useQuickNote.getState().opener?.focus();
          opens.current = false;
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("quickNote.title")}</DialogTitle>
        </DialogHeader>
        <QuickNote
          autoFocus
          onOpen={(page) => {
            opens.current = true;
            close();
            void navigate(pageLink(page));
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** One that was saved as the box closed, and couldn't be, says so where the person is now. */
function useSaysWhatFailed(open: boolean): void {
  const outcome = useQuickNote((state) => state.outcome);
  const said = useRef(outcome);
  useEffect(() => {
    if (said.current === outcome) return;
    said.current = outcome;
    if (open || !outcome || outcome.kind === "saved") return;
    toast.error(t("quickNote.notSavedYet"), {
      action: { label: t("quickNote.openIt"), onClick: openQuickNote },
    });
  }, [open, outcome]);
}
