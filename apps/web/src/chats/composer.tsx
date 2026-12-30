// Where the person writes to a Chat. Its words live in zustand, so they
// survive moving around; the composer reads only its words and the Session's
// record, never the streaming Transcript. They take context chips, dropped on them or
// added by a menu, sent as `@` mentions and images, the person's own pictures and files,
// which are Attachments (message-files.ts), and Pages mentioned in the words
// (message-field.tsx).

import { Filled, slot } from "../filled.tsx";
import { Button } from "@loom/ui/components/button";
import { MessageBox, MessageBoxBar, MessageBoxChoices } from "@loom/ui/components/message-box";
import {
  hasRepository,
  midTurn,
  workspaceStateFacts,
  type Mention,
  type Session,
} from "@loom/contract";
import { t } from "@loom/language";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUp, LoaderCircle, PauseCircle, Play, Square } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { sayWithReason } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { EndedNote } from "../workspaces/ended-note.tsx";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { AgentChoice, ReasoningChoice } from "./agent-choice.tsx";
import { ChatColumn } from "./chat-column.tsx";
import { AttachFiles, ChipList } from "./chip-list.tsx";
import {
  newChatComposerKey,
  newWorkspaceChatKey,
  useComposerStore,
  type SendsTo,
} from "./composer-store.ts";
import { useContextDrop } from "./context-drop.ts";
import { useAddFiles, useOnceThere } from "./message-files.ts";
import { usePages } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { chatLink, newChatLink, type Checkout } from "../shell/links.ts";
import { ownDropAttribute } from "../workbench/drops.ts";
import { MessageField } from "./message-field.tsx";
import {
  useMessageIn,
  useReasoning,
  useSendMessage,
  useStartChat,
  useStartInWorkspace,
  whyNotNow,
  type ComposerMessage,
} from "./send-message.ts";
import { useWorkingChat } from "./sessions-query.ts";
import { useChatSession } from "./transcript-store.ts";

function ComposerBox({
  composerKey: ownKey,
  to,
  label,
  placeholder,
  sending,
  blocked: otherWorks = false,
  waits = null,
  bar,
  stop,
  onSend,
  autoFocus,
  checkout,
  opensFiles = true,
  children,
}: {
  composerKey: string;
  /** What its message goes to. */
  to: SendsTo;
  label: string;
  placeholder: string;
  sending: boolean;
  /** Nothing can be sent now; the message can still be written. */
  blocked?: boolean;
  /** Why nothing can be sent now, in words, where nothing else on the page says so. */
  waits?: string | null;
  /** Sits on the box, joined to it. */
  bar?: ReactNode;
  /**
   * Claude works: Stop stands in Send's place, and beside it once there are
   * words or files of the person's to send, which then wait for the turn. A file
   * of the checkout alone isn't: Ask Claude attaches one by itself.
   */
  stop?: { pending: boolean; onStop: () => void };
  onSend: (message: ComposerMessage) => void;
  /** Takes the focus when it appears: the person asked to write here. */
  autoFocus?: boolean;
  /**
   * Where the chat works: its Pages and files come first when one is mentioned. Null for
   * one across all Projects, undefined until that is known.
   */
  checkout: Checkout | null | undefined;
  /**
   * Whether its agent opens files. One that doesn't gets the person's own, and
   * nothing of a repository.
   */
  opensFiles?: boolean;
  /** What else goes with the message, after its files: how the agent works. */
  children?: ReactNode;
}) {
  // Once it has started a chat, the person writes on in that one, which opens in a moment.
  const composerKey = useComposerStore((state) => state.boxes[ownKey] ?? ownKey);
  const acrossProjects = checkout === null;
  const { text, chips, message, isWhole } = useMessageIn(composerKey, {
    opensFiles,
    acrossProjects,
  });
  const blocked = otherWorks || waits !== null || composerKey !== ownKey;
  const waitsId = useId();
  const sendable = isWhole && (!stop || text.trim() !== "" || message.attachments.length > 0);
  const canSend = sendable && !sending && !blocked;
  const onceThere = useOnceThere(composerKey, { to, canSend, send: () => onSend(message) });
  const send = () => {
    if (canSend) onceThere.send();
  };
  const waitsForFiles = onceThere.waitsFor !== null;
  const spinner = useAfter(sending || waitsForFiles, spinnerAfterMs);
  const drop = useContextDrop(composerKey, opensFiles);
  const addFiles = useAddFiles(composerKey, opensFiles);
  const box = useRef<HTMLDivElement>(null);

  // Context from a menu goes to the chat's composer that shows.
  const setAgentComposer = useComposerStore((state) => state.setAgentComposer);
  useEffect(() => {
    if (!opensFiles) return;
    setAgentComposer(composerKey);
    return () => {
      if (useComposerStore.getState().agentComposer === composerKey) setAgentComposer(null);
    };
  }, [opensFiles, composerKey, setAgentComposer]);

  return (
    <div>
      {waits && (
        <p id={waitsId} className="px-3 pb-1.5 text-2xs text-muted-foreground">
          {waits}
        </p>
      )}
      {bar}
      <form
        aria-label={label}
        data-dropping={drop.dropping || undefined}
        {...{ [ownDropAttribute]: true }}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
        {...drop.handlers}
      >
        <MessageBox ref={box} className="relative" data-dropping={drop.dropping || undefined}>
          <ChipList
            composerKey={composerKey}
            chips={chips}
            onceThere={onceThere}
            className="px-3 pt-3"
          />
          <MessageField
            ownKey={ownKey}
            composerKey={composerKey}
            placeholder={placeholder}
            autoFocus={autoFocus}
            checkout={checkout}
            opensFiles={opensFiles}
            frame={box}
            onWrite={onceThere.hold}
            onFiles={addFiles}
            onSend={send}
          />
          <OpensOthers mentions={message.mentions} projectId={checkout?.projectId} />
          <MessageBoxBar>
            <AttachFiles composerKey={composerKey} opensFiles={opensFiles} />
            <MessageBoxChoices>{children}</MessageBoxChoices>
            {stop && (
              <Button
                type="button"
                size="send"
                variant={sendable ? "secondary" : "default"}
                aria-label={t("chats.write.stop")}
                title={t("chats.write.stop")}
                disabled={stop.pending}
                onClick={stop.onStop}
              >
                <Square className="size-3 fill-current" />
              </Button>
            )}
            {(!stop || sendable) && (
              <Button
                type="submit"
                size="send"
                aria-label={t("chats.write.sendNow")}
                title={t("chats.write.sendNow")}
                disabled={!canSend || waitsForFiles}
                aria-describedby={waits ? waitsId : undefined}
              >
                {spinner ? <LoaderCircle className="animate-spin" /> : <ArrowUp />}
              </Button>
            )}
          </MessageBoxBar>
        </MessageBox>
      </form>
    </div>
  );
}

/** Says what a Mention does where the chat couldn't see the Page without it: never across all Projects. */
export function OpensOthers({
  mentions = [],
  projectId,
}: {
  mentions?: readonly Mention[] | undefined;
  projectId: string | undefined;
}) {
  const pages = usePages();
  const others = new Set(
    mentions.flatMap(({ pageId }) => {
      const page = pages?.find(({ id }) => id === pageId);
      return page && projectId && page.projectId !== projectId ? [pageId] : [];
    }),
  );
  if (others.size === 0) return null;
  return (
    <p className="px-4 pb-1.5 text-2xs text-muted-foreground">
      {t(others.size === 1 ? "chats.write.opensOne" : "chats.write.opensSeveral")}
    </p>
  );
}

/**
 * Another chat works in the Worktree, and only one may at a time: it opens,
 * or stops, from here.
 */
export function AnotherChatWorking({ chat }: { chat: Session }) {
  const stop = useMutation({
    ...orpc.session.stop.mutationOptions(),
    onError: (error) => sayWithReason(t("chats.failed.stopOther"), error),
  });
  return (
    <div
      role="status"
      aria-label={t("chats.write.otherWorks")}
      className="flex flex-wrap items-center gap-2 rounded-xl border p-2 pl-3 text-row"
    >
      <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" />
      <p className="min-w-0 flex-1">
        <Filled text={t("chats.write.otherWorksIn", { chat: slot })}>
          <Link {...chatLink(chat)} className="text-link underline underline-offset-4">
            {chat.title}
          </Link>
        </Filled>
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={stop.isPending}
        onClick={() => stop.mutate({ sessionId: chat.id })}
      >
        <Square />
        {t("chats.write.stopIt")}
      </Button>
    </div>
  );
}

/**
 * A chat from before its Project had a repository still opens no files, where the
 * person may expect it to. Without a repository there is nothing to say.
 */
function NoFilesHere({ session }: { session: Session }) {
  const project = useProjects()?.find(({ id }) => id === session.projectId);
  if (!project || !hasRepository(project)) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 px-3 text-2xs text-muted-foreground">
      {t("chats.write.olderThanRepository", { project: project.name })}
      <Button variant="link" size="xs" className="-ml-1.5" asChild>
        <Link {...newChatLink({ projectId: project.id })}>{t("chats.write.startNew")}</Link>
      </Button>
    </p>
  );
}

/** The composer under an open chat, with Stop while a turn runs. */
export function ChatComposer({
  sessionId,
  bar,
  autoFocus,
}: {
  sessionId: string;
  /** Sits on the message box. */
  bar?: ReactNode;
  autoFocus?: boolean;
}) {
  const session = useChatSession(sessionId);
  const { isSending, send } = useSendMessage(sessionId);
  const workspace = useWorkspace(session?.workspaceId ?? "");
  const waits = whyNotNow(workspace);
  // While it lands, the Workspace's bar already says for what everything waits.
  const barSays = bar !== undefined && workspace?.state === "landing";
  // A Workspace's chat waits while another works in its Worktree.
  const otherWorking = useWorkingChat(session?.workspaceId, sessionId);
  const stop = useMutation({
    ...orpc.session.stop.mutationOptions(),
    onError: (error) => sayWithReason(t("chats.failed.stop"), error),
  });
  const resume = useMutation({
    ...orpc.session.resume.mutationOptions(),
    onError: (error) => sayWithReason(t("chats.failed.resume"), error),
  });
  const { reasoning, pick } = useReasoning(session);
  const running = midTurn(session?.state);
  const opensFiles = !session || session.toolSet === "everything";

  return (
    <ChatColumn className="flex flex-col gap-2 pb-4">
      {session?.state === "interrupted" && (
        <div
          role="status"
          aria-label={t("chats.write.interrupted")}
          className="flex flex-wrap items-center gap-2 rounded-xl border p-2 pl-3 text-row"
        >
          <PauseCircle className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">{t("chats.write.interruptedWhy")}</span>
          <Button
            size="sm"
            disabled={resume.isPending || otherWorking !== undefined || waits !== null}
            onClick={() => resume.mutate({ sessionId })}
          >
            <Play />
            {t("chats.write.resume")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={stop.isPending}
            onClick={() => stop.mutate({ sessionId })}
          >
            {t("chats.write.dismiss")}
          </Button>
        </div>
      )}
      {otherWorking && <AnotherChatWorking chat={otherWorking} />}
      {session && !opensFiles && <NoFilesHere session={session} />}
      <ComposerBox
        composerKey={sessionId}
        to={{ chat: sessionId }}
        label={t("chats.write.send")}
        placeholder={t(running ? "chats.write.sendWaits" : "chats.write.send")}
        sending={isSending}
        blocked={otherWorking !== undefined || barSays}
        waits={barSays ? null : waits}
        bar={bar}
        {...(running
          ? { stop: { pending: stop.isPending, onStop: () => stop.mutate({ sessionId }) } }
          : {})}
        autoFocus={autoFocus}
        checkout={
          session &&
          (session.projectId === null
            ? null
            : { projectId: session.projectId, workspaceId: session.workspaceId ?? null })
        }
        opensFiles={opensFiles}
        onSend={send}
      >
        {session && (
          <ReasoningChoice reasoning={reasoning} onChange={(picked) => pick(sessionId, picked)} />
        )}
      </ComposerBox>
    </ChatColumn>
  );
}

/**
 * Starts a Chat in a Project, or across all of them, then opens it, unless `onStarted`
 * shows it, or the person has gone elsewhere.
 */
export function NewChatComposer({
  projectId,
  composerKey = newChatComposerKey(projectId ?? ""),
  placeholder = t("chats.write.workOn"),
  autoFocus,
  children,
  onStarted,
}: {
  /** Null for a chat across all Projects, which has nothing but their Pages. */
  projectId: string | null;
  /** What keeps its words; each Project has its own unless this says otherwise. */
  composerKey?: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** In the bar, before how the agent works: Home's picker of the Project. */
  children?: ReactNode;
  onStarted?: (session: Session) => void;
}) {
  const { choice, onChange, isSending, send } = useStartChat(projectId, { composerKey, onStarted });
  const project = useProjects()?.find(({ id }) => id === projectId);
  return (
    <ComposerBox
      composerKey={composerKey}
      to={{ project: projectId }}
      label={t("chats.write.start")}
      placeholder={placeholder}
      sending={isSending}
      autoFocus={autoFocus}
      checkout={projectId === null ? null : { projectId }}
      opensFiles={projectId !== null && (!project || hasRepository(project))}
      onSend={send}
    >
      {children}
      <AgentChoice choice={choice} permissions={projectId !== null} onChange={onChange} />
    </ComposerBox>
  );
}

/**
 * Starts another chat in a Workspace: a Session in its Worktree, which becomes
 * its current one, then opens the Workspace, unless `onStarted` shows the chat.
 */
export function NewWorkspaceChatComposer({
  workspaceId,
  autoFocus,
  bar,
  onStarted,
}: {
  workspaceId: string;
  autoFocus?: boolean;
  /** Sits on the message box. */
  bar?: ReactNode;
  onStarted?: (session: Session) => void;
}) {
  const composerKey = newWorkspaceChatKey(workspaceId);
  const workspace = useWorkspace(workspaceId);
  const { choice, onChange, isSending, send } = useStartInWorkspace(workspaceId, {
    composerKey,
    onStarted,
  });
  const otherWorking = useWorkingChat(workspaceId);
  if (workspace && workspaceStateFacts[workspace.state].ended) {
    return <EndedNote workspace={workspace} />;
  }
  return (
    <ChatColumn className="flex flex-col gap-2 pb-4">
      {otherWorking && <AnotherChatWorking chat={otherWorking} />}
      <ComposerBox
        composerKey={composerKey}
        to={{ workspace: workspaceId }}
        label={t("chats.write.startHere")}
        placeholder={t("chats.write.workOnHere")}
        sending={isSending}
        blocked={otherWorking !== undefined}
        waits={whyNotNow(workspace)}
        bar={bar}
        autoFocus={autoFocus}
        checkout={workspace && { projectId: workspace.projectId, workspaceId }}
        onSend={send}
      >
        <AgentChoice choice={choice} onChange={onChange} />
      </ComposerBox>
    </ChatColumn>
  );
}
