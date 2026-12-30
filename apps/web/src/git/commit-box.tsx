// The commit box at the foot of Changes: a message, Draft message
// (one model call on the staged diff), and Commit staged, which commits what is
// staged onto the Workspace branch. Ctrl Enter commits too. When committing is
// withheld, the box says why.

import type { GitStatus, Workspace, WorkspaceRefusal } from "@loom/contract";
import { workspaceActions } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Textarea } from "@loom/ui/components/textarea";
import { LoaderCircle, Sparkles } from "lucide-react";
import { useId } from "react";
import { commitMessageKey, useComposerStore } from "../chats/composer-store.ts";
import { withReason } from "../failure.ts";
import { spinnerAfterMs, stageWordsAfterMs, useAfter } from "../use-after.ts";
import { withheldWords } from "../workspaces/withheld.ts";
import { useCommit, useDraftMessage } from "./git-query.ts";

export function CommitBox({ workspace, status }: { workspace: Workspace; status: GitStatus }) {
  const key = commitMessageKey(workspace.id);
  const message = useComposerStore((state) => state.words[key] ?? "");
  const setWords = useComposerStore((state) => state.setWords);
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
    commit.mutate({ workspaceId: workspace.id, message: message.trim() });
  };

  return (
    <div className="flex shrink-0 flex-col gap-2 border-t px-3 pt-2 pb-3">
      <Textarea
        aria-label={t("git.message")}
        placeholder={t("git.message")}
        rows={2}
        className="max-h-40 resize-none"
        value={message}
        disabled={!allowed.allowed}
        onChange={(event) => setWords(key, event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            run();
          }
        }}
      />
      {withheld && (
        <p id={`${ids}-why`} className="text-2xs text-muted-foreground">
          {withheldWords("committing", withheld)}
        </p>
      )}
      {commit.isError && (
        <p role="alert" className="text-row text-destructive">
          {withReason(t("git.commitFailed"), commit.error)}
        </p>
      )}
      {draft.isError && (
        <p role="alert" className="text-row text-destructive">
          {withReason(t("git.draftFailed"), draft.error)}
        </p>
      )}
      <DraftingWords drafting={draft.isPending} />
      <div className="flex items-center gap-2">
        <DraftButton
          drafting={draft.isPending}
          disabled={!canDraft || busy}
          onDraft={() => {
            commit.reset();
            draft.mutate({ workspaceId: workspace.id });
          }}
        />
        <Button
          size="sm"
          className="flex-1"
          disabled={!canCommit}
          aria-describedby={withheld ? `${ids}-why` : undefined}
          onClick={run}
        >
          {commit.isPending
            ? t("git.committing")
            : staged > 0
              ? t("git.commitStaged", { number: String(staged) })
              : t("git.commit")}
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
      aria-label={t("git.draftMessage")}
      title={t("git.draftFrom")}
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
      {late ? t("git.drafting") : ""}
    </p>
  );
}
