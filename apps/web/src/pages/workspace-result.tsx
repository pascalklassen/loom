// What a landed Workspace changed, on its line in the Page it was started from: when it
// landed and as what, which folds open to its Result. Claude writes that from the commit
// once it has landed; the person types over it where it stands. Without one the commit's
// title stands there.

import { commitTitle, maxWorkspaceResult, type Workspace } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Textarea } from "@loom/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { FoldArrow } from "../chats/fold-row.tsx";
import { dayInWords } from "../day-words.ts";
import { withReason } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { useNow } from "../workspaces/workspace-age.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";

type Landing = NonNullable<Workspace["landing"]>;

/** "#12" for one that landed through a PR, or else its commit. */
const landedAs = ({ prUrl, commit }: Landing): string => {
  const [, number] = /\/pull\/(\d+)/.exec(prUrl ?? "") ?? [];
  return number === undefined ? commit.slice(0, 7) : `#${number}`;
};

export function LandedFold({
  landing,
  open,
  onToggle,
}: {
  landing: Landing;
  open: boolean;
  onToggle: () => void;
}) {
  const now = useNow();
  return (
    // Over the row, all of which leads to the Workspace.
    <Button
      variant="fold"
      size="sm"
      aria-expanded={open}
      className="relative shrink-0 sm:-mr-2 max-sm:mt-1 max-sm:-ml-2.5 max-sm:touch:mt-0 max-sm:touch:-mb-1.5 max-sm:touch:-ml-3.5"
      onClick={onToggle}
    >
      {t("pages.workspaces.landed", {
        day: dayInWords(landing.at, now),
        commit: landedAs(landing),
      })}
      <FoldArrow open={open} />
    </Button>
  );
}

/** The words that stand there, and what the person typed that isn't saved yet. */
export function useResult(workspace: Workspace, onFailed: () => void) {
  const { result } = workspace;
  const words = result?.state === "written" ? result.text : commitTitle(workspace);
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState<string | null>(null);
  const save = useMutation(
    orpc.workspace.setResult.mutationOptions({
      onSuccess: (saved, { text }) => {
        queryClient.setQueryData<Workspace[]>(workspacesQuery.queryKey, (all) =>
          all?.map((each) => (each.id === saved.id ? saved : each)),
        );
        // Not what was typed since.
        setTyped((now) => (now?.trim() === text ? null : now));
      },
      onError: onFailed,
    }),
  );
  const discard = () => {
    setTyped(null);
    save.reset();
  };
  return {
    isWriting: result?.state === "writing",
    words: typed ?? words,
    type: setTyped,
    trouble: save.isError ? withReason(t("pages.workspaces.resultFailed"), save.error) : undefined,
    leave: () => {
      const text = typed?.trim();
      if (text === undefined) return;
      const isSame = text === words || (text === "" && result === undefined);
      if (isSame) return discard();
      save.mutate({ workspaceId: workspace.id, text });
    },
    discard,
  };
}

export function WorkspaceResult({
  workspace,
  result: { isWriting, words, trouble, type, leave, discard },
}: {
  workspace: Workspace;
  result: ReturnType<typeof useResult>;
}) {
  if (isWriting) {
    return (
      <p role="status" className="py-1 pr-2 pb-2 pl-8.5 text-row text-muted-foreground">
        {t("pages.workspaces.writing")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1 pb-2 pl-6.5">
      <Textarea
        variant="result"
        rows={1}
        aria-label={t("pages.workspaces.result", { title: workspace.title })}
        aria-invalid={trouble !== undefined || undefined}
        placeholder={commitTitle(workspace)}
        maxLength={maxWorkspaceResult}
        enterKeyHint="done"
        value={words}
        onChange={(event) => type(event.target.value)}
        onBlur={leave}
        onKeyDown={(event) => {
          // While a word is composed, these are for it.
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.stopPropagation();
            discard();
          }
        }}
      />
      {trouble !== undefined && (
        <p role="alert" className="px-2 text-row wrap-anywhere text-destructive">
          {trouble}
        </p>
      )}
    </div>
  );
}
