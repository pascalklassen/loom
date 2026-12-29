// Going back to a Version: at once, or once the person has said that values which don't fit
// may go. A Database and a row say what couldn't be brought back, and offer Undo.

import {
  databaseOf,
  type LeftAlone,
  type OpenedVersion,
  type Page,
  type RestoreAsks,
} from "@loom/contract";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ComponentProps } from "react";
import { leftInWords } from "../chats/turn-undo.tsx";
import { dayInWords, timeInWords } from "../day-words.ts";
import { AskFirst, misfitsInWords } from "../databases/ask-first.tsx";
import { did, rememberChanges } from "../databases/ways-back.ts";
import { sayFailed } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { usePages } from "./pages-query.ts";

export function useRestoring(page: Page, version: OpenedVersion | undefined, done: () => void) {
  const queryClient = useQueryClient();
  const pages = usePages() ?? [];
  const [asks, setAsks] = useState<RestoreAsks[]>([]);
  const home = page.database ? page : databaseOf(pages, page);
  const mutation = useMutation(
    orpc.page.restore.mutationOptions({
      onSuccess: ({ asks: asked, restored, left, changes }) => {
        setAsks(asked);
        if (asked.length > 0) return;
        done();
        const missing = missingInWords(left);
        if (!restored) {
          if (missing) toast("There was nothing to restore", { description: missing });
        } else if (home || missing) {
          const when = `${dayInWords(version!.at, Date.now())}, ${timeInWords(version!.at)}`;
          did(queryClient, `Restored the Version of ${when}.`, changes, { description: missing });
        }
      },
      onError: (error) => sayFailed("restore this Version", error),
    }),
  );
  const restore = (emptying: Record<string, number> = {}) => {
    const call = mutation.mutateAsync({ pageId: page.id, versionId: version!.id, emptying });
    if (home) rememberChanges(queryClient, home.id, call);
    // What went wrong is said already.
    void call.catch(() => {});
  };
  return {
    asks,
    waiting: mutation.isPending,
    restore: () => restore(),
    /** Although these don't fit. */
    goOn: () =>
      restore(Object.fromEntries(asks.map(({ propertyId, misfits }) => [propertyId, misfits]))),
    cancel: () => setAsks([]),
  };
}

/** "Not brought back: Price, and the type of Length." */
function missingInWords(left: readonly LeftAlone[]): string | undefined {
  const others = left.filter(({ what }) => what !== "database");
  const words = [
    ...(others.length < left.length ? ["It stays a Database, since it has Properties."] : []),
    ...(others.length > 0 ? [`Not brought back: ${leftInWords(others)}.`] : []),
  ];
  return words.join(" ") || undefined;
}

/** What the rows would lose, before they do. */
export function AskToRestore({
  asks,
  waiting,
  cancel,
  goOn,
  ...insets
}: Pick<ReturnType<typeof useRestoring>, "asks" | "waiting" | "cancel" | "goOn"> &
  Pick<ComponentProps<typeof AskFirst>, "inset" | "wordsInset">) {
  return (
    <AskFirst
      label="Restore this Version?"
      goOn="Restore anyway"
      waiting={waiting}
      cancel={cancel}
      change={goOn}
      {...insets}
    >
      {asks.map(({ propertyId, property, type, ...fit }) => (
        <p key={propertyId}>
          {misfitsInWords(fit, property)} {whatBecomes(type, fit.misfits === 1)}
        </p>
      ))}
      <p>
        {asks.length === 1
          ? "The Property as it is now goes to the Trash with all its values."
          : "The Properties as they are now go to the Trash with all their values."}
      </p>
    </AskFirst>
  );
}

function whatBecomes(type: RestoreAsks["type"], isOne: boolean): string {
  if (type === "status") return `${isOne ? "That Task gets" : "Those Tasks get"} another status.`;
  if (type === "tags") return `${isOne ? "That row keeps" : "Those rows keep"} what does fit.`;
  return `${isOne ? "It" : "Those"} will be empty.`;
}
