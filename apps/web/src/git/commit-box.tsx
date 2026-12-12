// The commit box at the foot of the Changes panel (plan step 8.11): a message,
// Draft message (one model call on the staged diff), and Commit staged, which
// commits what is staged onto the Workspace branch. Ctrl Enter commits too.
// When committing is withheld, the box says why.

import type { GitStatus, Workspace, WorkspaceRefusal } from "@loom/contract";
import { workspaceActions } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Textarea } from "@loom/ui/components/textarea";
import { Sparkles } from "lucide-react";
import { useId } from "react";
import { commitMessageKey, useComposerStore } from "../chats/composer-store.ts";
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
          {draft.error.message}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Draft message"
          title="Draft a message from the staged change"
          disabled={!canDraft || busy}
          aria-busy={draft.isPending || undefined}
          onClick={() => {
            commit.reset();
            draft.mutate(undefined, { onSuccess: (drafted) => setDraft(key, drafted) });
          }}
        >
          <Sparkles />
        </Button>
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
