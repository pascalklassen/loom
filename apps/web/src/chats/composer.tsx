// Where the person writes to a Chat. Its words live in zustand, so they
// survive moving around; the composer reads only its words and the Session's
// record, never the streaming Transcript. They take context chips, dropped on them or
// added by a menu, sent as `@` mentions and images, the person's own pictures and files,
// which are Attachments (message-files.ts), and Pages mentioned in the words
// (message-field.tsx).

import { Button } from "@loom/ui/components/button";
import { MessageBox, MessageBoxBar } from "@loom/ui/components/message-box";
import { toast } from "@loom/ui/components/sonner";
import { cn } from "@loom/ui/lib/class-names";
import {
  hasRepository,
  midTurn,
  workspaceStateFacts,
  type Mention,
  type Session,
} from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowUp,
  FileDiff,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Paperclip,
  PauseCircle,
  Play,
  Square,
  TextSelect,
  X,
} from "lucide-react";
import { use, useEffect, useId, useRef, type ReactNode } from "react";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { tryAgain, useSending } from "../attachments/sending.ts";
import { orpc } from "../rpc/client.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { EndedNote } from "../workspaces/ended-note.tsx";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { AgentChoice } from "./agent-choice.tsx";
import { ChatColumn } from "./chat-column.tsx";
import {
  newChatComposerKey,
  newWorkspaceChatKey,
  useComposerStore,
  type SendsTo,
} from "./composer-store.ts";
import { attachmentsOf, chipKey, chipLabel, chipPlace, type ContextChip } from "./context-chips.ts";
import { useContextDrop } from "./context-drop.ts";
import { takeOff, useAddFiles, useOnceThere, type OnceThere } from "./message-files.ts";
import { useTakesLong } from "../pages/attached-file-view.tsx";
import { failedWords, unsentWords } from "../pages/attachment-words.ts";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { chatLink, newChatLink, type Checkout } from "../shell/links.ts";
import { ownDropAttribute } from "../workbench/drops.ts";
import { MessageField } from "./message-field.tsx";
import {
  useMessageIn,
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
            {/* On a phone they take a second line rather than lose their words. */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">{children}</div>
            {stop && (
              <Button
                type="button"
                size="send"
                variant={sendable ? "secondary" : "default"}
                aria-label="Stop"
                title="Stop"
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
                aria-label="Send"
                title="Send"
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
      {others.size === 1
        ? "Claude can read and change this Page and everything in it"
        : "Claude can read and change these Pages and everything in them"}
    </p>
  );
}

const chipIcons: Record<Exclude<ContextChip["kind"], "page">, typeof FileText> = {
  file: FileText,
  lines: TextSelect,
  diff: FileDiff,
  image: ImageIcon,
  attachment: Paperclip,
  outside: Paperclip,
  words: TextSelect,
};

/** The chips of a composer, each removable before sending, and what its message still waits for. */
export function ChipList({
  composerKey,
  chips,
  onceThere,
  label = "Context",
  className,
}: {
  composerKey: string;
  chips: readonly ContextChip[];
  /** Of a message that can be sent before its files are there. */
  onceThere?: OnceThere;
  label?: string;
  className?: string;
}) {
  const adding = useComposerStore((state) => state.adding[composerKey]) ?? [];
  const waitsFor = onceThere?.waitsFor ?? null;
  if (chips.length === 0 && adding.length === 0) return null;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {chips.length > 0 && (
        <ul aria-label={label} className="flex flex-wrap gap-1">
          {chips.map((chip) => (
            <Chip key={chipKey(chip)} composerKey={composerKey} chip={chip} />
          ))}
        </ul>
      )}
      {attachmentsOf(chips).map(({ id, name }) => (
        <NotSent key={id} id={id} name={name} />
      ))}
      {(waitsFor !== null || adding.length > 0) && (
        <p role="status" className="text-2xs wrap-anywhere text-muted-foreground">
          {waitsFor === null
            ? `Adding ${adding.map(({ name }) => name).join(", ")}…`
            : waitsFor === ""
              ? "Sends as soon as it can."
              : `Sends once Loom has ${waitsFor}.`}
        </p>
      )}
    </div>
  );
}

/** Under the chips, of one that isn't sent by itself: why, and the way to send it all the same. */
function NotSent({ id, name }: { id: string; name: string }) {
  const server = use(AttachmentServerContext);
  const trouble = useSending(({ files }) => files[id]?.trouble);
  if (!trouble) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-1.5 text-2xs">
      <span className="wrap-anywhere text-muted-foreground">
        {name}: {failedWords[trouble]}
      </span>
      <Button
        type="button"
        variant="outline"
        size="xs"
        aria-label={`Try again to send ${name}`}
        onClick={() => tryAgain(server, id)}
      >
        Try again
      </Button>
    </div>
  );
}

function Chip({ composerKey, chip }: { composerKey: string; chip: ContextChip }) {
  const label = chipLabel(chip);
  return (
    <li
      title={chipPlace(chip)}
      className="flex max-w-full items-center gap-1 rounded-md bg-chip py-0.5 pr-0.5 pl-1.5 text-2xs text-foreground"
    >
      <ChipSign chip={chip} />
      <span className="truncate">{label}</span>
      {chip.kind === "attachment" && <HowFar id={chip.id} />}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`Remove ${label}`}
        onClick={() => takeOff(composerKey, chip)}
      >
        <X />
      </Button>
    </li>
  );
}

/** How much of a file has arrived, once that takes longer than a moment. */
function HowFar({ id }: { id: string }) {
  const sending = useSending(({ files }) => files[id]);
  const takesLong = useTakesLong(sending !== undefined && !sending.waits);
  if (!sending || sending.trouble || !(sending.waits || takesLong)) return null;
  const share = sending.file.size === 0 ? 1 : sending.sent / sending.file.size;
  return (
    <span className="shrink-0 text-muted-foreground tabular-nums">
      {sending.waits ? unsentWords : `${Math.round(share * 100)}%`}
    </span>
  );
}

function ChipSign({ chip }: { chip: ContextChip }) {
  const pages = usePages();
  if (chip.kind === "page") {
    return (
      <span className="flex shrink-0 text-muted-foreground [&>svg]:size-3">
        <PageIcon icon={pages?.find(({ id }) => id === chip.id)?.icon ?? null} />
      </span>
    );
  }
  const isPicture = chip.kind === "attachment" && chip.width !== undefined;
  const Icon = isPicture ? ImageIcon : chipIcons[chip.kind];
  return <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" />;
}

/**
 * Files from the person's computer, picked rather than dropped: the keyboard's
 * way to what dropping a file does.
 */
export function AttachFiles({
  composerKey,
  opensFiles = true,
}: {
  composerKey: string;
  /** Whether the chat's agent opens files on this computer. */
  opensFiles?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const addFiles = useAddFiles(composerKey, opensFiles);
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
          addFiles(files);
        }}
      />
    </>
  );
}

/**
 * Another chat works in the Worktree, and only one may at a time: it opens,
 * or stops, from here.
 */
export function AnotherChatWorking({ chat }: { chat: Session }) {
  const stop = useMutation({
    ...orpc.session.stop.mutationOptions(),
    onError: () => toast.error("Couldn't stop the other chat"),
  });
  return (
    <div
      role="status"
      aria-label="Another chat is working"
      className="flex flex-wrap items-center gap-2 rounded-xl border p-2 pl-3 text-row"
    >
      <LoaderCircle className="size-4 shrink-0 animate-spin text-muted-foreground" />
      <p className="min-w-0 flex-1">
        Another chat is working in this Worktree:{" "}
        <Link {...chatLink(chat)} className="text-link underline underline-offset-4">
          {chat.title}
        </Link>
        . Stop it to send here.
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={stop.isPending}
        onClick={() => stop.mutate({ sessionId: chat.id })}
      >
        <Square />
        Stop it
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
      This chat is older than {project.name}'s repository and can't open its files.
      <Button variant="link" size="xs" className="-ml-1.5" asChild>
        <Link {...newChatLink({ projectId: project.id })}>Start a new chat</Link>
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
    onError: () => toast.error("Couldn't stop the turn"),
  });
  const resume = useMutation({
    ...orpc.session.resume.mutationOptions(),
    onError: () => toast.error("Couldn't resume the Chat"),
  });
  const running = midTurn(session?.state);
  const opensFiles = !session || session.toolSet === "everything";

  return (
    <ChatColumn className="flex flex-col gap-2 pb-4">
      {session?.state === "interrupted" && (
        <div
          role="status"
          aria-label="Interrupted"
          className="flex flex-wrap items-center gap-2 rounded-xl border p-2 pl-3 text-row"
        >
          <PauseCircle className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            Interrupted. Resume picks the conversation up where it left off.
          </span>
          <Button
            size="sm"
            disabled={resume.isPending || otherWorking !== undefined || waits !== null}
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
      {otherWorking && <AnotherChatWorking chat={otherWorking} />}
      {session && !opensFiles && <NoFilesHere session={session} />}
      <ComposerBox
        composerKey={sessionId}
        to={{ chat: sessionId }}
        label="Send a message"
        placeholder={running ? "Send a message; it waits for the turn" : "Send a message"}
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
      />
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
  placeholder = "What should Claude work on?",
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
      label="Start a Chat"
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
        label="Start a chat"
        placeholder="What should Claude work on? It works in this Worktree."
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
