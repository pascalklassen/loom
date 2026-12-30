// The question before something leaves the Trash for good, which can't be undone.
// A refusal shows in the dialog, and nothing is gone then.

import type { TrashEntry } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { whyFailed } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { useKnown } from "../shell/trail.ts";
import { goneFromTrash } from "./deleting.ts";
import { useTrash } from "./trash-query.ts";
import { emptyWords, entryTitle, forGoodWords } from "./trash-words.ts";

/** One thing, or everything that was in the Trash when it was asked. */
export type Asked = { one: TrashEntry } | { all: readonly TrashEntry[] };

/** Closed while `asked` is null. */
export function ForGoodDialog({
  asked,
  onClose,
  returnFocus,
}: {
  asked: Asked | null;
  onClose: () => void;
  /** Called once it has closed. */
  returnFocus: () => void;
}) {
  const queryClient = useQueryClient();
  const deleting = useMutation({
    ...orpc.trash.deleteForGood.mutationOptions(),
    onSuccess: ({ ids }) => {
      goneFromTrash(queryClient, ids);
      onClose();
    },
  });
  // It keeps its words while it fades out.
  const [last, setLast] = useState(asked);
  if (asked && asked !== last) setLast(asked);
  const close = () => {
    if (deleting.isPending) return;
    deleting.reset();
    onClose();
  };
  return (
    <Dialog open={asked !== null} onOpenChange={(open) => open || close()}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        {last && (
          <>
            <Words asked={last} />
            {deleting.isError && (
              <p role="alert" className="wrap-anywhere text-destructive">
                {whyFailed(deleting.error)}
              </p>
            )}
            <DialogFooter>
              {/* First, so the dialog opens on it. */}
              <Button variant="outline" disabled={deleting.isPending} onClick={close}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="destructive"
                disabled={deleting.isPending}
                onClick={() =>
                  deleting.mutate({
                    ids: "one" in last ? [last.one.id] : last.all.map(({ id }) => id),
                  })
                }
              >
                {"one" in last ? t("trash.deleteForGood") : t("trash.empty")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Words({ asked }: { asked: Asked }) {
  const known = useKnown();
  const trash = useTrash() ?? [];
  return (
    <DialogHeader>
      <DialogTitle className="mr-6 wrap-anywhere">
        {"one" in asked ? t("trash.askOne", { title: entryTitle(asked.one) }) : t("trash.askAll")}
      </DialogTitle>
      <DialogDescription>
        {"one" in asked ? forGoodWords(asked.one, trash, known) : emptyWords(asked.all)}
      </DialogDescription>
    </DialogHeader>
  );
}
