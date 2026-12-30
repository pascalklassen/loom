// Sessions and their Transcripts. A Chat is a Session a person starts in a
// Project, or across all of them.

import { z } from "zod";
import {
  agentEvent,
  permissionMode,
  reasoning,
  toolSet,
  turnVerdict,
  waitingAnswer,
  waitingId,
} from "./agent.ts";
import { liveListOutput } from "./live-list.ts";
import { liveOutput } from "./live.ts";
import { mentionsDontFit, mentionsFit, sentMention, sentPassage } from "./mention.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";
import {
  emptyMessage,
  messageFields,
  saysSomething,
  sentAttachment,
} from "./message-attachment.ts";
import { turnId, undonePage } from "./turn-undo.ts";

export const sessionId = z.uuid();

/** Kept apart from how the last turn ended (`lastTurn`). */
export const sessionState = z.enum([
  /** No turn is running. */
  "idle",
  /** A turn runs. */
  "working",
  /** A turn waits on a Waiting point. */
  "needs-you",
  /** A turn was cut off by a restart or a crash; it can be resumed. */
  "interrupted",
]);
export type SessionState = z.infer<typeof sessionState>;

/**
 * Whether a turn is under way: running, or waiting on the person and going
 * on once answered. At most one Session per Worktree is.
 */
export function midTurn(state: SessionState | undefined): boolean {
  return state === "working" || state === "needs-you";
}

export const session = z.object({
  id: sessionId,
  /** Null for an All Projects chat, which is in none and works on the Pages of all. */
  projectId: projectId.nullable(),
  kind: z.literal("chat"),
  /** The workspace whose Worktree the Session works in; absent for a Project's own Chats. */
  workspaceId: z.uuid().optional(),
  /** The first message, shortened, until the person names it. */
  title: z.string(),
  /** The agent it runs, as its definition names it: `claude`, `fake`. */
  agent: z.string().min(1),
  state: sessionState,
  permissionMode,
  /**
   * What its agent works with: without a repository there is no shell and no files. Null
   * for a set only a newer Loom knows: the chat can be read, but no agent starts in it.
   */
  toolSet: toolSet.nullable(),
  /** The model asked for; the agent's default when absent. */
  model: z.string().min(1).optional(),
  /** How much the agent reasons; what its own settings say when absent. */
  reasoning: reasoning.optional(),
  /** How the last turn ended; null before the first one ends. */
  lastTurn: z
    .object({ verdict: turnVerdict, error: z.string().optional(), at: z.int().nonnegative() })
    .nullable(),
  /** The Pages the turn under way has written on so far; absent when there are none. */
  editing: z.array(z.uuid()).optional(),
  /**
   * The Page its Workspace was started from says something else than the agent knows. The
   * person's next message brings it; absent when there is nothing new.
   */
  sourceChanged: z.literal(true).optional(),
  /** Milliseconds since the epoch. */
  createdAt: z.int().nonnegative(),
  updatedAt: z.int().nonnegative(),
});
export type Session = z.infer<typeof session>;

/** Which kind of client answered a Waiting point. */
export const answeringClient = z.enum(["desktop", "browser"]);
export type AnsweringClient = z.infer<typeof answeringClient>;

/** What a Transcript holds: the agent's events, and Loom's own. */
export const transcriptEvent = z.discriminatedUnion("type", [
  ...agentEvent.options,
  /** The person's message. */
  z.object({
    type: z.literal("user-message"),
    text: z.string(),
    /** The pictures and files that went with it, when there were any. */
    attachments: z.array(sentAttachment).optional(),
    /** Only their names, as messages had them before Loom kept them. */
    images: z.array(z.string()).optional(),
    files: z.array(z.string()).optional(),
    /** The Pages mentioned in it, and the words of Pages that went along. */
    mentions: z.array(sentMention).optional(),
    passages: z.array(sentPassage).optional(),
    /** The Workspace's Source, when the message brought the agent what was changed in it. */
    sourceChanged: z.object({ pageId: z.uuid(), title: z.string() }).optional(),
  }),
  /** Loom couldn't start or reach the agent. */
  z.object({ type: z.literal("agent-error"), text: z.string().min(1) }),
  /** A Waiting point's first answer, which won it; the agent hears it next. */
  z.object({
    type: z.literal("waiting-answered"),
    waitingId,
    answer: waitingAnswer,
    by: answeringClient,
  }),
  /** The person took back what a turn changed in these Pages, or had it done again. */
  z.object({ type: z.literal("turn-undone"), turn: turnId, pages: z.array(undonePage) }),
]);
export type TranscriptEvent = z.infer<typeof transcriptEvent>;

export const transcriptEntry = z.object({
  /** The entry's place in its Session's Transcript; increases, with gaps. */
  seq: z.int().positive(),
  /** Milliseconds since the epoch. */
  at: z.int().nonnegative(),
  event: transcriptEvent,
});
export type TranscriptEntry = z.infer<typeof transcriptEntry>;

/** A Session and its whole Transcript, a streaming block's deltas folded into one. */
export const sessionSnapshot = z.object({
  session,
  entries: z.array(transcriptEntry),
});
export type SessionSnapshot = z.infer<typeof sessionSnapshot>;

export const sessionDelta = z.discriminatedUnion("type", [
  z.object({ type: z.literal("entry"), entry: transcriptEntry }),
  z.object({ type: z.literal("session"), session }),
]);
export type SessionDelta = z.infer<typeof sessionDelta>;

export const sessionCreateInput = z
  .object({
    /** Null for an All Projects chat. It is decided here, once: no chat changes to one or back. */
    projectId: projectId.nullable(),
    /** The first message; the Session starts working on it at once. */
    ...messageFields,
    permissionMode: permissionMode.optional(),
    model: z.string().min(1).optional(),
    reasoning: reasoning.optional(),
  })
  .refine(saysSomething, emptyMessage)
  .refine(mentionsFit, { error: mentionsDontFit });

export const sessionSendInput = z
  .object({ sessionId, ...messageFields })
  .refine(saysSomething, emptyMessage)
  .refine(mentionsFit, { error: mentionsDontFit });
export type SessionSendInput = z.infer<typeof sessionSendInput>;

export const sessionRef = z.object({ sessionId });

export const sessionSetReasoningInput = z.object({
  sessionId,
  /** Null for what the agent's own settings say. */
  reasoning: reasoning.nullable(),
});

export const sessionAnswerInput = z.object({
  sessionId,
  waitingId,
  answer: waitingAnswer,
  /** Where the person answered, shown on the card. */
  client: answeringClient,
});

export const sessionUndoInput = z.object({
  sessionId,
  turn: turnId,
  /** Only in these Pages; in every one the turn changed when absent. */
  pageIds: z.array(z.uuid()).min(1).optional(),
  /** Does again what was undone. */
  again: z.boolean(),
});

export const sessionContract = defineContract({
  /** Every Session, kept live, newest first. */
  list: procedure({ permission: "read", callers: ["person", "agent"] }).output(
    liveListOutput(session),
  ),
  /**
   * The Waiting points open now, across Sessions. The app closes notifications
   * for any others when it opens.
   */
  openWaiting: procedure({ permission: "read", callers: ["person"] }).output(
    z.array(z.object({ sessionId, waitingId })),
  ),
  /** One Session and its Transcript, kept live. */
  subscribe: procedure({ permission: "read", callers: ["person", "agent"] })
    .input(sessionRef)
    .output(liveOutput(sessionSnapshot, sessionDelta)),
  /**
   * Starts a Chat in a Project, or across all of them, with its first message. An image naming a file
   * refuses as `files.read` does (`outside-checkout`), and with BAD_REQUEST
   * when the file isn't an image an agent takes.
   *
   * The Pages in `mentions` are the ones the person picked: from then on the
   * Session may read and change each of them and everything in it, whatever Project it
   * is in. Only a person can call this, and nothing else gives that right.
   */
  create: procedure({ permission: "operate", callers: ["person"] })
    .input(sessionCreateInput)
    .output(session),
  /**
   * Sends the person's message. While a turn runs it waits for it. A
   * workspace's Session refuses with CONFLICT, and the code
   * `another-session-working`, while another Session works in its Worktree.
   * Its images are read as `create`'s are, from the Session's checkout, and its
   * Mentions give the same right.
   */
  send: procedure({ permission: "operate", callers: ["person"] })
    .input(sessionSendInput)
    .output(session),
  /**
   * Sets how much the agent reasons from the person's next message on. A turn that
   * runs may go on as it began.
   */
  setReasoning: procedure({ permission: "operate", callers: ["person"] })
    .input(sessionSetReasoningInput)
    .output(session),
  /**
   * Answers a Waiting point. The first answer wins; a later one, or one to a
   * point that was withdrawn, fails with CONFLICT. An answer that doesn't fit
   * the point fails with BAD_REQUEST.
   */
  answer: procedure({ permission: "operate", callers: ["person"] })
    .input(sessionAnswerInput)
    .output(session),
  /**
   * Continues an interrupted Session: its agent resumes the conversation and
   * is told to carry on. CONFLICT when the Session isn't interrupted.
   */
  resume: procedure({ permission: "operate", callers: ["person"] })
    .input(sessionRef)
    .output(session),
  /**
   * Takes back what a turn changed in Pages, or does it again, all at once.
   * Answers with the Pages it was about; the Transcript hears of them too
   * (`turn-undone`). CONFLICT once the turn is more than 30 days ago.
   */
  undoTurn: procedure({ permission: "operate", callers: ["person"] })
    .input(sessionUndoInput)
    .output(z.object({ pages: z.array(undonePage) })),
  /** Stops the running turn. The Session stays, idle. */
  stop: procedure({ permission: "operate", callers: ["person"] })
    .input(sessionRef)
    .output(session),
});
