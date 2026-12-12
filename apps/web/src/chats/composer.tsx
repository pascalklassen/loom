// Where the person writes to a Chat. The draft lives in zustand, so it
// survives moving around; the composer reads only its draft and the Session's
// record, never the streaming Transcript.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { Textarea } from "@loom/ui/components/textarea";
import { applyListDelta, type Session, type Workspace } from "@loom/contract";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { LoaderCircle, PauseCircle, Play, SendHorizontal, Square } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { orpc } from "../rpc/client.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { newChatDraftKey, newWorkspaceDraftKey, useComposerStore } from "./composer-store.ts";
import { sessionsQuery } from "./sessions-query.ts";
import { threadLink } from "./threads.ts";
import { useChatSession } from "./transcript-store.ts";

/** True once `active` has held for `ms`: a spinner after a short wait. */
function useAfter(active: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!active) {
      setLate(false);
      return;
    }
    const timer = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return active && late;
}

function ComposerBox({
  draftKey,
  label,
  placeholder,
  sending,
  onSend,
  autoFocus,
  children,
}: {
  draftKey: string;
  label: string;
  placeholder: string;
  sending: boolean;
  onSend: (text: string) => void;
  /** Takes the focus when it appears: the person asked to write here. */
  autoFocus?: boolean;
  children?: ReactNode;
}) {
  const text = useComposerStore((state) => state.drafts[draftKey] ?? "");
  const setDraft = useComposerStore((state) => state.setDraft);
  const spinner = useAfter(sending, 200);
  const send = () => {
    const message = text.trim();
    if (message && !sending) onSend(message);
  };
  return (
    <form
      aria-label={label}
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <Textarea
        aria-label="Message"
        placeholder={placeholder}
        value={text}
        autoFocus={autoFocus}
        className="max-h-48"
        onChange={(event) => setDraft(draftKey, event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        {children}
        <Button type="submit" size="sm" disabled={sending || !text.trim()}>
          {spinner ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
          Send
        </Button>
      </div>
    </form>
  );
}

/** The composer under an open thread, with Stop while a turn runs. */
export function ChatComposer({ sessionId }: { sessionId: string }) {
  const session = useChatSession(sessionId);
  const clearDraft = useComposerStore((state) => state.clearDraft);
  const setDraft = useComposerStore((state) => state.setDraft);
  const send = useMutation({
    ...orpc.session.send.mutationOptions(),
    onError: (_error, input) => {
      setDraft(sessionId, input.text);
      toast.error("Couldn't send the message");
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
  const running = session?.state === "working" || session?.state === "needs-you";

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
            disabled={resume.isPending}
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
      <ComposerBox
        draftKey={sessionId}
        label="Send a message"
        placeholder={running ? "Send a message; it waits for the turn" : "Send a message"}
        sending={send.isPending}
        onSend={(text) => {
          clearDraft(sessionId);
          send.mutate({ sessionId, text });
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
  const draftKey = newChatDraftKey(projectId);
  const clearDraft = useComposerStore((state) => state.clearDraft);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    ...orpc.session.create.mutationOptions(),
    onSuccess: (session) => {
      clearDraft(draftKey);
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
      draftKey={draftKey}
      label="Start a Chat"
      placeholder="What should Claude work on?"
      sending={create.isPending}
      autoFocus={autoFocus}
      onSend={(text) => create.mutate({ projectId, text })}
    />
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
  const draftKey = newWorkspaceDraftKey(projectId);
  const clearDraft = useComposerStore((state) => state.clearDraft);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    ...orpc.workspace.create.mutationOptions(),
    onSuccess: (workspace) => {
      clearDraft(draftKey);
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
      draftKey={draftKey}
      label="Start a workspace"
      placeholder="What should change? The workspace gets its own Worktree and branch."
      sending={create.isPending}
      onSend={(text) => create.mutate({ projectId, text })}
    />
  );
}
