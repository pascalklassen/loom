// The commit box at the foot of the Changes panel (plan step 8.11): a message,
// Draft message (one model call on the staged diff), and Commit staged, which
// commits what is staged onto the Workspace branch. Ctrl Enter commits too.
// When committing is withheld, the box says why.

import type { GitStatus, Workspace, WorkspaceRefusal } from "@loom/contract";
import { workspaceActions } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Textarea } from "@loom/ui/components/textarea";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useId } from "react";
import { commitMessageKey, useComposerStore } from "../chats/composer-store.ts";
import { spinnerAfterMs, stageWordsAfterMs, useAfter } from "../use-after.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { useCommit, useDraftMessage } from "./git-query.ts";

export function CommitBox({ workspace, status }: { workspace: Workspace; status: GitStatus }) {
  const key = commitMessageKey(workspace.id);
  const message = useComposerStore((state) => state.drafts[key] ?? "");
  const setDraft = useComposerStore((state) => state.setDraft);
  const clearDraft = useComposerStore((state) => state.clearDraft);
  const commit = useCommit(workspace.id);
  const draft = useDraftMessage(workspace.id);
  const ids = useId();

  const staged = status.staged.length;
  const allowed = workspaceActions(workspace).commit;
  const withheld: WorkspaceRefusal | null = !allowed.allowed
    ? allowed.reason
    : status.conflicted.length > 0
      ? "unresolved-conflicts"
      : staged === 0
        ? "nothing-staged"
        : null;
  // Drafting reads only the staged diff: conflicts elsewhere don't stop it.
  const canDraft = withheld === null || withheld === "unresolved-conflicts";
  const busy = commit.isPending || draft.isPending;
  const canCommit = withheld === null && message.trim() !== "" && !busy;

  const run = () => {
    if (!canCommit) return;
    draft.reset();
    commit.mutate(message.trim(), { onSuccess: () => clearDraft(key) });
  };

  return (
    <div className="flex shrink-0 flex-col gap-2 border-t px-3 pt-2 pb-3">
      <Textarea
        aria-label="Commit message"
        placeholder="Commit message"
        rows={2}
        className="max-h-40 resize-none"
        value={message}
        disabled={!allowed.allowed}
        onChange={(event) => setDraft(key, event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            run();
          }
        }}
      />
      {withheld && (
        <p id={`${ids}-why`} className="text-2xs text-muted-foreground">
          {withheldWords("Committing", withheld)}
        </p>
      )}
      {commit.isError && (
        <p role="alert" className="text-row text-destructive">
          Couldn't commit. {commit.error.message}
        </p>
      )}
      {draft.isError && (
        <p role="alert" className="text-row text-destructive">
          Couldn't draft a message. {draft.error.message}
        </p>
      )}
      <DraftingWords drafting={draft.isPending} />
      <div className="flex items-center gap-2">
        <DraftButton
          drafting={draft.isPending}
          disabled={!canDraft || busy}
          onDraft={() => {
            commit.reset();
            draft.mutate(undefined, { onSuccess: (drafted) => setDraft(key, drafted) });
          }}
        />
        <Button
          size="sm"
          className="flex-1"
          disabled={!canCommit}
          aria-describedby={withheld ? `${ids}-why` : undefined}
          onClick={run}
        >
          {commit.isPending ? "Committing…" : staged > 0 ? `Commit staged (${staged})` : "Commit"}
        </Button>
      </div>
    </div>
  );
}

/**
 * Draft message: one model call, which takes seconds. Disabled at once, a
 * spinner after about 200 ms (docs/STYLEGUIDE.md, Feedback timing).
 */
export function DraftButton({
  drafting,
  disabled,
  onDraft,
}: {
  drafting: boolean;
  disabled: boolean;
  onDraft: () => void;
}) {
  const spinner = useAfter(drafting, spinnerAfterMs);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Draft message"
      title="Draft a message from the staged change"
      disabled={disabled}
      aria-busy={drafting || undefined}
      onClick={onDraft}
    >
      {spinner ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
    </Button>
  );
}

/** What a draft that takes a while is doing, said after about 3 s. */
export function DraftingWords({ drafting }: { drafting: boolean }) {
  const late = useAfter(drafting, stageWordsAfterMs);
  return (
    <p role="status" className="text-2xs text-muted-foreground empty:hidden">
      {late ? "Drafting a message from the staged change…" : ""}
    </p>
  );
}
