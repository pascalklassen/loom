// Going back to a Version: at once, or once the person has said that values which don't fit
// may go. A Database and a row say what couldn't be brought back, and offer Undo.

import {
  databaseOf,
  type LeftAlone,
  type OpenedVersion,
  type Page,
  type RestoreAsks,
} from "@loom/contract";
import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ComponentProps } from "react";
import { momentInWords } from "./version-words.ts";
import { leftInWords } from "../chats/turn-undo.tsx";
import { AskFirst, misfitsInWords } from "../databases/ask-first.tsx";
import { did, rememberChanges } from "../databases/ways-back.ts";
import { sayWithReason } from "../failure.ts";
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
          if (missing) toast(t("pages.history.nothingToRestore"), { description: missing });
        } else if (home || missing) {
          const when = momentInWords(version!.at, Date.now());
          did(queryClient, t("pages.history.restored", { when }), changes, {
            description: missing,
          });
        }
      },
      onError: (error) => sayWithReason(t("pages.history.restoreFailed"), error),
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
    ...(others.length < left.length ? [t("pages.history.staysDatabase")] : []),
    ...(others.length > 0
      ? [t("pages.history.notBroughtBack", { names: leftInWords(others) })]
      : []),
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
      label={t("pages.history.restoreAsk")}
      goOn={t("pages.history.restoreAnyway")}
      waiting={waiting}
      cancel={cancel}
      change={goOn}
      {...insets}
    >
      {asks.map(({ propertyId, property, type, ...fit }) => (
        <p key={propertyId}>
          {misfitsInWords(fit, property)} {whatBecomes(type, fit.misfits)}
        </p>
      ))}
      <p>{t("pages.history.propertyGoes", { count: asks.length })}</p>
    </AskFirst>
  );
}

function whatBecomes(type: RestoreAsks["type"], count: number): string {
  if (type === "status") return t("pages.history.otherStatus", { count });
  if (type === "tags") return t("pages.history.keepsFitting", { count });
  return t("pages.history.willBeEmpty", { count });
}
