// Where the person writes to a Chat. Its words live in zustand, so they
// survive moving around; the composer reads only its words and the Session's
// record, never the streaming Transcript. The Agent panel's composers take
// context chips, dropped on them or added by a menu, sent as `@` mentions and
// images (docs/decisions/ui-and-editor.md, Context chips).

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { Textarea } from "@loom/ui/components/textarea";
import { applyListDelta, midTurn, type Session, type Workspace } from "@loom/contract";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  FileDiff,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Paperclip,
  PauseCircle,
  Play,
  SendHorizontal,
  Square,
  TextSelect,
  X,
} from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { orpc } from "../rpc/client.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { refusalOf } from "../workspaces/workspace-refusal.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import {
  newChatComposerKey,
  newThreadComposerKey,
  newWorkspaceComposerKey,
  useComposerStore,
  type Sent,
} from "./composer-store.ts";
import {
  chipKey,
  chipLabel,
  chipPlace,
  contextMessage,
  type ContextChip,
} from "./context-chips.ts";
import { chipsOfFiles, useContextDrop } from "./context-drop.ts";
import { ownDropAttribute } from "../workbench/drops.ts";
import { sessionsQuery, useWorkingThread } from "./sessions-query.ts";
import { threadLink } from "./threads.ts";
import { useChatSession } from "./transcript-store.ts";

/** What a composer sends: its words with the chips' mentions, and its images. */
export type ComposerMessage = ReturnType<typeof contextMessage>;

function ComposerBox({
  composerKey,
  label,
  placeholder,
  sending,
  blocked,
  onSend,
  autoFocus,
  context,
  children,
}: {
  composerKey: string;
  label: string;
  placeholder: string;
  sending: boolean;
  /** Nothing can be sent now; the message can still be written. */
  blocked?: boolean;
  /** Called with the message and what made it, to put back if sending fails. */
  onSend: (message: ComposerMessage, sent: Sent) => void;
  /** Takes the focus when it appears: the person asked to write here. */
  autoFocus?: boolean;
  /**
   * The Agent panel's composer: it takes context chips, dropped on it or
   * added by a menu (docs/decisions/ui-and-editor.md, Context chips).
   */
  context?: boolean;
  children?: ReactNode;
}) {
  const text = useComposerStore((state) => state.words[composerKey] ?? "");
  const chips = useComposerStore((state) => state.chips[composerKey] ?? noChips);
  const setWords = useComposerStore((state) => state.setWords);
  const spinner = useAfter(sending, spinnerAfterMs);
  const message = contextMessage(chips, text);
  const send = () => {
    if (message.text && !sending && !blocked) onSend(message, { words: text, chips });
  };
  const drop = useContextDrop(composerKey);

  // Context from a menu goes to the Agent panel's composer that shows.
  const setAgentComposer = useComposerStore((state) => state.setAgentComposer);
  useEffect(() => {
    if (!context) return;
    setAgentComposer(composerKey);
    return () => {
      if (useComposerStore.getState().agentComposer === composerKey) setAgentComposer(null);
    };
  }, [context, composerKey, setAgentComposer]);

  return (
    <form
      aria-label={label}
      data-dropping={drop.dropping || undefined}
      {...(context ? { [ownDropAttribute]: true } : {})}
      className="flex flex-col gap-2 rounded-lg data-dropping:ring-2 data-dropping:ring-ring"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      {...(context ? drop.handlers : {})}
    >
      {context && chips.length > 0 && <ChipList composerKey={composerKey} chips={chips} />}
      <Textarea
        aria-label="Message"
        placeholder={placeholder}
        value={text}
        autoFocus={autoFocus}
        className="max-h-48"
        onChange={(event) => setWords(composerKey, event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        {context && <AttachFiles composerKey={composerKey} />}
        <span className="flex-1" />
        {children}
        <Button type="submit" size="sm" disabled={sending || blocked || !message.text}>
          {spinner ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
          Send
        </Button>
      </div>
    </form>
  );
}

const noChips: ContextChip[] = [];

const chipIcons: Record<ContextChip["kind"], typeof FileText> = {
  file: FileText,
  lines: TextSelect,
  diff: FileDiff,
  image: ImageIcon,
  picture: ImageIcon,
  attached: Paperclip,
};

/** The chips of a composer, each removable before sending. */
function ChipList({ composerKey, chips }: { composerKey: string; chips: readonly ContextChip[] }) {
  const removeChip = useComposerStore((state) => state.removeChip);
  return (
    <ul aria-label="Context" className="flex flex-wrap gap-1">
      {chips.map((chip) => {
        const Icon = chipIcons[chip.kind];
        const label = chipLabel(chip);
        return (
          <li
            key={chipKey(chip)}
            title={chipPlace(chip)}
            className="flex max-w-full items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-1.5 text-2xs text-foreground"
          >
            <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
            <span className="truncate">{label}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${label}`}
              onClick={() => removeChip(composerKey, chip)}
            >
              <X />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Files from the person's computer, picked rather than dropped: the keyboard's
 * way to what dropping a file does.
 */
function AttachFiles({ composerKey }: { composerKey: string }) {
  const input = useRef<HTMLInputElement>(null);
  const addChips = useComposerStore((state) => state.addChips);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Attach files"
        title="Attach files"
        onClick={() => input.current?.click()}
      >
        <Paperclip />
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void chipsOfFiles(files).then((chips) => addChips(composerKey, chips));
        }}
      />
    </>
  );
}

/**
 * Another thread works in the Worktree, and only one may at a time
 * (docs/decisions/sessions-and-transcripts.md): it opens, or stops, from here.
 */
export function AnotherThreadWorking({ thread }: { thread: Session }) {
  const stop = useMutation({
    ...orpc.session.stop.mutationOptions(),
    onError: () => toast.error("Couldn't stop the other thread"),
  });
  return (
    <div
      role="status"
      aria-label="Another thread is working"
      className="flex flex-wrap items-center gap-2 rounded-lg border p-2 pl-3 text-row"
    >
      <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" />
      <p className="min-w-0 flex-1">
        Another thread is working in this Worktree:{" "}
        <Link {...threadLink(thread)} className="text-link underline underline-offset-4">
          {thread.title}
        </Link>
        . Stop it to send here.
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={stop.isPending}
        onClick={() => stop.mutate({ sessionId: thread.id })}
      >
        <Square />
        Stop it
      </Button>
    </div>
  );
}

/** The composer under an open thread, with Stop while a turn runs. */
export function ChatComposer({ sessionId }: { sessionId: string }) {
  const session = useChatSession(sessionId);
  // A workspace's thread waits while another works in its Worktree.
  const otherWorking = useWorkingThread(session?.workspaceId, sessionId);
  const clearComposer = useComposerStore((state) => state.clearComposer);
  const restore = useComposerStore((state) => state.restore);
  const send = useMutation({
    ...orpc.session.send.mutationOptions(),
    onError: (error) => {
      toast.error(
        refusalOf(error) === "another-session-working"
          ? error.message
          : "Couldn't send the message",
      );
    },
  });
  const stop = useMutation({
    ...orpc.session.stop.mutationOptions(),
    onError: () => toast.error("Couldn't stop the turn"),
  });
  const resume = useMutation({
    ...orpc.session.resume.mutationOptions(),
    onError: () => toast.error("Couldn't resume the Chat"),
  });
  const running = midTurn(session?.state);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-3 pt-2 pb-3">
      {session?.state === "interrupted" && (
        <div
          role="status"
          aria-label="Interrupted"
          className="flex flex-wrap items-center gap-2 rounded-lg border p-2 pl-3 text-row"
        >
          <PauseCircle className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            Interrupted. Resume picks the conversation up where it left off.
          </span>
          <Button
            size="sm"
            disabled={resume.isPending || otherWorking !== undefined}
            onClick={() => resume.mutate({ sessionId })}
          >
            <Play />
            Resume
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={stop.isPending}
            onClick={() => stop.mutate({ sessionId })}
          >
            Dismiss
          </Button>
        </div>
      )}
      {otherWorking && <AnotherThreadWorking thread={otherWorking} />}
      <ComposerBox
        composerKey={sessionId}
        label="Send a message"
        placeholder={running ? "Send a message; it waits for the turn" : "Send a message"}
        sending={send.isPending}
        blocked={otherWorking !== undefined}
        context
        onSend={(message, sent) => {
          clearComposer(sessionId);
          send.mutate(
            { sessionId, ...message },
            // What was sent comes back to the composer when it can't be.
            { onError: () => restore(sessionId, sent) },
          );
        }}
      >
        {running && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={stop.isPending}
            onClick={() => stop.mutate({ sessionId })}
          >
            <Square />
            Stop
          </Button>
        )}
      </ComposerBox>
    </div>
  );
}

/** Starts a Chat in a Project, then opens it as the Agent panel's thread. */
export function NewChatComposer({
  projectId,
  autoFocus,
}: {
  projectId: string;
  autoFocus?: boolean;
}) {
  const composerKey = newChatComposerKey(projectId);
  const clearComposer = useComposerStore((state) => state.clearComposer);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    ...orpc.session.create.mutationOptions(),
    onSuccess: (session) => {
      clearComposer(composerKey);
      // The Agent panel finds the thread in the list, which the server's delta may not have reached yet.
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions) =>
        sessions ? applyListDelta(sessions, { type: "upsert", item: session }) : sessions,
      );
      void navigate(threadLink(session));
    },
    onError: () => toast.error("Couldn't start the Chat"),
  });
  return (
    <ComposerBox
      composerKey={composerKey}
      label="Start a Chat"
      placeholder="What should Claude work on?"
      sending={create.isPending}
      autoFocus={autoFocus}
      context
      onSend={(message) => create.mutate({ projectId, ...message })}
    />
  );
}

/**
 * Starts another thread in a workspace: a Session in its Worktree, which
 * becomes its current one, then opens it in the Agent panel.
 */
export function NewThreadComposer({
  workspaceId,
  autoFocus,
}: {
  workspaceId: string;
  autoFocus?: boolean;
}) {
  const composerKey = newThreadComposerKey(workspaceId);
  const otherWorking = useWorkingThread(workspaceId);
  const clearComposer = useComposerStore((state) => state.clearComposer);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const start = useMutation({
    ...orpc.workspace.startSession.mutationOptions(),
    onSuccess: (session) => {
      clearComposer(composerKey);
      // The Agent panel finds the thread in the list, which the server's delta may not have reached yet.
      queryClient.setQueryData<Session[]>(sessionsQuery.queryKey, (sessions) =>
        sessions ? applyListDelta(sessions, { type: "upsert", item: session }) : sessions,
      );
      void navigate(threadLink(session));
    },
    onError: (error) =>
      toast.error(
        refusalOf(error) === "another-session-working"
          ? error.message
          : "Couldn't start the thread",
      ),
  });
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-3 pt-2 pb-3">
      {otherWorking && <AnotherThreadWorking thread={otherWorking} />}
      <ComposerBox
        composerKey={composerKey}
        label="Start a thread"
        placeholder="What should Claude work on? It works in this Worktree."
        sending={start.isPending}
        blocked={otherWorking !== undefined}
        autoFocus={autoFocus}
        context
        onSend={(message) => start.mutate({ workspaceId, ...message })}
      />
    </div>
  );
}

/**
 * Starts a workspace in a Project, then opens it: a Worktree, its setup, then a
 * Session working on the message (docs/decisions/workspaces.md).
 */
export function NewWorkspaceComposer({
  projectId,
  onStarted,
}: {
  projectId: string;
  /** Called once the workspace exists, as its place opens. */
  onStarted?: () => void;
}) {
  const composerKey = newWorkspaceComposerKey(projectId);
  const clearWords = useComposerStore((state) => state.clearWords);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    ...orpc.workspace.create.mutationOptions(),
    onSuccess: (workspace) => {
      clearWords(composerKey);
      onStarted?.();
      // The workspace's page checks the list, which the server's delta may not have reached yet.
      queryClient.setQueryData<Workspace[]>(workspacesQuery.queryKey, (workspaces) =>
        workspaces ? applyListDelta(workspaces, { type: "upsert", item: workspace }) : workspaces,
      );
      void navigate({
        to: "/projects/$projectId/workspaces/$workspaceId",
        params: { projectId, workspaceId: workspace.id },
      });
    },
    onError: () => toast.error("Couldn't start the workspace"),
  });
  return (
    <ComposerBox
      composerKey={composerKey}
      label="Start a workspace"
      placeholder="What should change? The workspace gets its own Worktree and branch."
      sending={create.isPending}
      onSend={({ text }) => create.mutate({ projectId, text })}
    />
  );
}
