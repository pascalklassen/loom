// A task's changes under review (plan step 5.4): the files it changed, one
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
import { TaskStateIcon, taskStateLabel } from "./task-state.tsx";
import { useTask } from "./tasks-query.ts";

export function ChangesView({
  projectId,
  taskId,
  file,
}: {
  projectId: string;
  taskId: string;
  file: string | undefined;
}) {
  const task = useTask(taskId);
  const session = useSession(task?.sessionId);
  const queryClient = useQueryClient();
  const changes = useQuery({
    ...orpc.task.changes.queryOptions({ input: { taskId } }),
    enabled: task?.state === "open" || task?.state === "setup-failed",
  });

  // The agent's turn may have changed files: look again when one ends.
  const turnEnded = session?.lastTurn?.at;
  useEffect(() => {
    if (turnEnded === undefined) return;
    void queryClient.invalidateQueries({ queryKey: orpc.task.key() });
  }, [turnEnded, queryClient]);

  const files = changes.data?.files ?? [];
  const selected = files.find((candidate) => candidate.path === file) ?? files[0];

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-4">
        <Button variant="ghost" size="icon-sm" asChild>
          <Link
            to="/projects/$projectId/tasks/$taskId"
            params={{ projectId, taskId }}
            aria-label="Back to the task"
          >
            <ArrowLeft />
          </Link>
        </Button>
        {task && <TaskStateIcon task={task} session={session} />}
        <h1 className="min-w-0 flex-1 truncate text-row font-medium">
          Changes{task ? `: ${task.title}` : ""}
        </h1>
        {task && (
          <span data-testid="task-state" className="text-2xs text-muted-foreground">
            {taskStateLabel(task, session)}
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
      {task && task.state !== "open" && task.state !== "setup-failed" ? (
        <p className="p-6 text-sm text-muted-foreground">
          {task.state === "closed"
            ? "The task is closed; its Worktree is gone."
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
            taskId={taskId}
            files={files}
            selected={selected?.path}
            loading={changes.isPending}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            {selected ? (
              <FileReview key={selected.path} taskId={taskId} file={selected} />
            ) : (
              !changes.isPending && (
                <p className="p-6 text-sm text-muted-foreground">
                  No changes yet. They appear here as the agent makes them.
                </p>
              )
            )}
            <NotesPanel taskId={taskId} canSend={task?.state === "open" && !!task.sessionId} />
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
  taskId,
  files,
  selected,
  loading,
}: {
  projectId: string;
  taskId: string;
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
          to="/projects/$projectId/tasks/$taskId/changes"
          params={{ projectId, taskId }}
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
function FileReview({ taskId, file }: { taskId: string; file: ChangedFile }) {
  const diff = useQuery(orpc.task.fileDiff.queryOptions({ input: { taskId, path: file.path } }));
  const [lines, setLines] = useState<LineRange | null>(null);
  const [comment, setComment] = useState("");
  const notes = useDraftNotes(taskId);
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
    addNote(taskId, { path: file.path, ...lines, comment: comment.trim() });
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
function NotesPanel({ taskId, canSend }: { taskId: string; canSend: boolean }) {
  const notes = useDraftNotes(taskId);
  const remove = useReviewNotesStore((state) => state.remove);
  const clear = useReviewNotesStore((state) => state.clear);
  const navigate = useNavigate();
  const send = useMutation({
    ...orpc.task.sendNotes.mutationOptions(),
    onSuccess: () => {
      clear(taskId);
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
              onClick={() => remove(taskId, note.id)}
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
              taskId,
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
