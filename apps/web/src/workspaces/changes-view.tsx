// A workspace's changes under review (plan step 5.4): the files it changed, one
// open in the review diff, and notes on its lines that go to the agent as one
// message. The open file is in the URL; unsent notes are local UI state.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { Textarea } from "@loom/ui/components/textarea";
import type { ChangedFile } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, MessageSquarePlus, RefreshCw, SendHorizontal, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "../chats/sessions-query.ts";
import { ReviewDiff, type LineRange } from "../code/review-diff.tsx";
import { orpc } from "../rpc/client.ts";
import { useDraftNotes, useReviewNotesStore } from "./review-notes-store.ts";
import { WorkspaceStateIcon, workspaceStateLabel } from "./workspace-state.tsx";
import { useWorkspace } from "./workspaces-query.ts";

export function ChangesView({
  projectId,
  workspaceId,
  file,
}: {
  projectId: string;
  workspaceId: string;
  file: string | undefined;
}) {
  const workspace = useWorkspace(workspaceId);
  const session = useSession(workspace?.sessionId);
  const queryClient = useQueryClient();
  const changes = useQuery({
    ...orpc.workspace.changes.queryOptions({ input: { workspaceId } }),
    enabled: workspace?.state === "open" || workspace?.state === "setup-failed",
  });

  // The agent's turn may have changed files: look again when one ends.
  const turnEnded = session?.lastTurn?.at;
  useEffect(() => {
    if (turnEnded === undefined) return;
    void queryClient.invalidateQueries({ queryKey: orpc.workspace.key() });
  }, [turnEnded, queryClient]);

  const files = changes.data?.files ?? [];
  const selected = files.find((candidate) => candidate.path === file) ?? files[0];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-4">
        <Button variant="ghost" size="icon-sm" asChild>
          <Link
            to="/projects/$projectId/workspaces/$workspaceId"
            params={{ projectId, workspaceId }}
            aria-label="Back to the workspace"
          >
            <ArrowLeft />
          </Link>
        </Button>
        {workspace && <WorkspaceStateIcon workspace={workspace} session={session} />}
        <h1 className="min-w-0 flex-1 truncate text-row font-medium">
          Changes{workspace ? `: ${workspace.title}` : ""}
        </h1>
        {workspace && (
          <span data-testid="workspace-state" className="text-2xs text-muted-foreground">
            {workspaceStateLabel(workspace, session)}
          </span>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={changes.isFetching}
          onClick={() => void changes.refetch()}
        >
          <RefreshCw className={cn(changes.isFetching && "animate-spin")} />
          Refresh
        </Button>
      </header>
      {workspace && workspace.state !== "open" && workspace.state !== "setup-failed" ? (
        <p className="p-6 text-sm text-muted-foreground">
          {workspace.state === "closed"
            ? "The workspace is closed; its Worktree is gone."
            : "Nothing to review yet."}
        </p>
      ) : changes.isError ? (
        <p role="alert" className="p-6 text-sm text-destructive">
          Couldn't read the changes: {changes.error.message}
        </p>
      ) : (
        <div className="flex min-h-0 flex-1">
          <FileList
            projectId={projectId}
            workspaceId={workspaceId}
            files={files}
            selected={selected?.path}
            loading={changes.isPending}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            {selected ? (
              <FileReview key={selected.path} workspaceId={workspaceId} file={selected} />
            ) : (
              !changes.isPending && (
                <p className="p-6 text-sm text-muted-foreground">
                  No changes yet. They appear here as the agent makes them.
                </p>
              )
            )}
            <NotesPanel
              workspaceId={workspaceId}
              canSend={workspace?.state === "open" && !!workspace.sessionId}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const statusMark: Record<ChangedFile["status"], string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
};

function FileList({
  projectId,
  workspaceId,
  files,
  selected,
  loading,
}: {
  projectId: string;
  workspaceId: string;
  files: readonly ChangedFile[];
  selected: string | undefined;
  loading: boolean;
}) {
  return (
    <nav
      aria-label="Changed files"
      aria-busy={loading}
      className="flex w-64 shrink-0 flex-col overflow-auto border-r py-1"
    >
      {files.map((file) => (
        <Link
          key={file.path}
          to="/projects/$projectId/workspaces/$workspaceId/changes"
          params={{ projectId, workspaceId }}
          search={(prev) => ({ ...prev, file: file.path })}
          aria-current={file.path === selected ? "page" : undefined}
          className="flex h-7 items-center gap-2 px-3 text-row hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:font-medium"
        >
          <span className="w-3 shrink-0 font-mono text-2xs text-muted-foreground">
            {statusMark[file.status]}
          </span>
          <span className="min-w-0 flex-1 truncate" title={file.path}>
            {file.path}
          </span>
          {!file.binary && (
            <span className="shrink-0 font-mono text-2xs text-muted-foreground">
              +{file.additions} −{file.deletions}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

/** One file's diff, with a note box for the lines selected on the changed side. */
function FileReview({ workspaceId, file }: { workspaceId: string; file: ChangedFile }) {
  const diff = useQuery(
    orpc.workspace.fileDiff.queryOptions({ input: { workspaceId, path: file.path } }),
  );
  const [lines, setLines] = useState<LineRange | null>(null);
  const [comment, setComment] = useState("");
  const notes = useDraftNotes(workspaceId);
  const addNote = useReviewNotesStore((state) => state.add);
  const marked = useMemo(() => notes.filter((note) => note.path === file.path), [notes, file.path]);
  const onSelectLines = useCallback((range: LineRange | null) => setLines(range), []);

  if (diff.isPending) {
    return <div aria-busy="true" className="flex-1" />;
  }
  if (diff.isError) {
    return (
      <p role="alert" className="p-6 text-sm text-destructive">
        Couldn't read {file.path}: {diff.error.message}
      </p>
    );
  }
  if (diff.data.unshown) {
    return (
      <p className="p-6 text-sm text-muted-foreground">
        {file.path} is {diff.data.unshown === "binary" ? "a binary file" : "too large to show"}.
      </p>
    );
  }
  const add = () => {
    if (!lines || !comment.trim()) return;
    addNote(workspaceId, { path: file.path, ...lines, comment: comment.trim() });
    setComment("");
  };
  const where = lines
    ? lines.startLine === lines.endLine
      ? `line ${lines.startLine}`
      : `lines ${lines.startLine}–${lines.endLine}`
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1">
        <ReviewDiff
          path={file.path}
          original={diff.data.original ?? ""}
          modified={diff.data.modified ?? ""}
          onSelectLines={diff.data.modified === null ? undefined : onSelectLines}
          markedLines={marked}
        />
      </div>
      {diff.data.modified !== null && (
        <form
          aria-label="Add a note"
          className="flex items-start gap-2 border-t p-2"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <Textarea
            aria-label="Note"
            rows={1}
            className="max-h-32 min-h-8"
            placeholder={
              where
                ? `A note on ${where} of ${file.path}`
                : "Select lines on the right to leave a note"
            }
            disabled={!lines}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                add();
              }
            }}
          />
          <Button type="submit" size="sm" variant="outline" disabled={!lines || !comment.trim()}>
            <MessageSquarePlus />
            Add note
          </Button>
        </form>
      )}
    </div>
  );
}

/** Unsent notes, and the button that sends them to the agent as one message. */
function NotesPanel({ workspaceId, canSend }: { workspaceId: string; canSend: boolean }) {
  const notes = useDraftNotes(workspaceId);
  const remove = useReviewNotesStore((state) => state.remove);
  const clear = useReviewNotesStore((state) => state.clear);
  const navigate = useNavigate();
  const send = useMutation({
    ...orpc.workspace.sendNotes.mutationOptions(),
    onSuccess: () => {
      clear(workspaceId);
      toast.success(notes.length === 1 ? "Note sent to the agent" : "Notes sent to the agent");
    },
    onError: () => toast.error("Couldn't send the notes"),
  });
  if (notes.length === 0) return null;
  return (
    <section aria-label="Notes" className="flex max-h-64 shrink-0 flex-col border-t">
      <ul className="flex flex-col divide-y overflow-auto">
        {notes.map((note) => (
          <li key={note.id} className="flex items-start gap-2 px-3 py-2 text-sm">
            <button
              type="button"
              className="shrink-0 font-mono text-2xs text-muted-foreground hover:underline"
              onClick={() =>
                void navigate({ to: ".", search: (prev) => ({ ...prev, file: note.path }) })
              }
            >
              {note.path}:
              {note.startLine === note.endLine
                ? note.startLine
                : `${note.startLine}-${note.endLine}`}
            </button>
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{note.comment}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Remove the note"
              onClick={() => remove(workspaceId, note.id)}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-end gap-2 border-t p-2">
        {!canSend && (
          <span className="text-2xs text-muted-foreground">The agent hasn't started yet.</span>
        )}
        <Button
          size="sm"
          disabled={!canSend || send.isPending}
          onClick={() =>
            send.mutate({
              workspaceId,
              notes: notes.map(({ path, startLine, endLine, comment }) => ({
                path,
                startLine,
                endLine,
                comment,
              })),
            })
          }
        >
          <SendHorizontal />
          {notes.length === 1
            ? "Send the note to the agent"
            : `Send ${notes.length} notes to the agent`}
        </Button>
      </div>
    </section>
  );
}
