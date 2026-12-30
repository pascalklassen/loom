// The neutral agent seam's data. Everything above an agent adapter speaks these
// shapes, never an agent's own protocol, so a Transcript stored today still
// reads the same when a second agent arrives.

import { z } from "zod";
import { toolPage } from "./loom-tools.ts";

/**
 * How much an agent may do without asking. An agent adapter maps each onto
 * its agent's own modes; never rename a value, since Sessions store them.
 * - `own`: whatever the agent's own settings say.
 * - `ask`: ask before anything that changes something.
 * - `accept-edits`: file edits go ahead; other changes ask.
 * - `auto`: the agent's own judgement decides, asking when unsure.
 * - `full-access`: nothing asks, except questions only the person can answer.
 */
export const permissionMode = z.enum(["own", "ask", "accept-edits", "auto", "full-access"]);
export type PermissionMode = z.infer<typeof permissionMode>;

/**
 * How much an agent thinks before and while it answers, the least first. Sessions and
 * Workspaces store it, so never rename a value. A model that lacks one runs at the next
 * lower one it has.
 */
export const reasoning = z.enum(["low", "medium", "high", "xhigh", "max"]);
export type Reasoning = z.infer<typeof reasoning>;

/**
 * Which tools a Session's agent has. It is fixed when the Session starts, whatever
 * becomes of its Project; Sessions store it, so never rename a value. No permission
 * mode and no setting of the person's adds to it.
 * - `everything`: Loom's own and all the agent brings, a shell and files among them.
 * - `pages-and-web`: Loom's own, the web and the person's MCP servers. Nothing that
 *   runs a command or opens a file.
 * - `pages`: Loom's own and nothing else, for a chat across all Projects. It sees every
 *   Page, so nothing in it may send anything out.
 */
export const toolSet = z.enum(["everything", "pages-and-web", "pages"]);
export type ToolSet = z.infer<typeof toolSet>;

/** What choosing an approval option means. These are ACP's permission option
 * kinds, so an ACP agent's options map onto Loom's without translation. */
export const approvalIntent = z.enum([
  "allow_once",
  "allow_always",
  "reject_once",
  "reject_always",
]);
export type ApprovalIntent = z.infer<typeof approvalIntent>;

/** The neutral record of an agent conversation. Only the agent's adapter reads
 * `nativeId` and `resumeCursor`. */
export const providerHandle = z.object({
  /** The adapter's protocol, e.g. `claude-sdk`. */
  transport: z.string().min(1),
  /** The agent, e.g. `claude`. */
  agent: z.string().min(1),
  /** The agent's own id for the conversation. */
  nativeId: z.string().min(1),
  resumeCursor: z.string().min(1).optional(),
});
export type ProviderHandle = z.infer<typeof providerHandle>;

/** What an agent can do. Branch on these, never on an agent's name. */
export const agentCapabilities = z.object({
  /** A message sent while a turn runs waits for it (`queue`), or is refused (`none`). */
  steering: z.enum(["queue", "none"]),
  /** Messages may carry images. */
  imagePrompts: z.boolean(),
  /** A closed conversation can be continued from its provider handle. */
  resume: z.boolean(),
});
export type AgentCapabilities = z.infer<typeof agentCapabilities>;

export const waitingId = z.string().min(1);

/** A tool call that waits for the person's leave. */
export const approvalWaitingPoint = z.object({
  kind: z.literal("approval"),
  id: waitingId,
  /** The tool call it is about, when the agent names one. */
  toolCallId: z.string().min(1).optional(),
  toolName: z.string().min(1),
  /** One line saying what the agent wants to do, for the card's heading. */
  title: z.string().min(1),
  input: z.record(z.string(), z.unknown()),
  options: z
    .array(z.object({ id: z.string().min(1), label: z.string().min(1), intent: approvalIntent }))
    .min(1),
});
export type ApprovalWaitingPoint = z.infer<typeof approvalWaitingPoint>;

/** Questions the agent asks the person. Full access never answers these. */
export const questionWaitingPoint = z.object({
  kind: z.literal("question"),
  id: waitingId,
  toolCallId: z.string().min(1).optional(),
  questions: z
    .array(
      z.object({
        /** The full question; answers are keyed by it. */
        question: z.string().min(1),
        /** A short label for it. */
        header: z.string(),
        multiSelect: z.boolean(),
        options: z.array(
          z.object({ label: z.string().min(1), description: z.string().optional() }),
        ),
      }),
    )
    .min(1),
});
export type QuestionWaitingPoint = z.infer<typeof questionWaitingPoint>;

/** A point where a Session waits for the person. Nothing times out. */
export const waitingPoint = z.discriminatedUnion("kind", [
  approvalWaitingPoint,
  questionWaitingPoint,
]);
export type WaitingPoint = z.infer<typeof waitingPoint>;
export type WaitingKind = WaitingPoint["kind"];

/** An answer to a Waiting point: an approval's option, or a question's answers. */
export const waitingAnswer = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("option"),
    optionId: z.string().min(1),
    /** The person's words to the agent, e.g. why they declined. */
    feedback: z.string().trim().min(1).optional(),
  }),
  z.object({
    kind: z.literal("answers"),
    /** Question text → answer. Several choices are joined with ", ". */
    answers: z.record(z.string(), z.string()),
  }),
]);
export type WaitingAnswer = z.infer<typeof waitingAnswer>;

/** How a turn ended, kept apart from the Session's state. */
export const turnVerdict = z.enum([
  /** The agent finished. */
  "success",
  /** The agent or its service failed. */
  "failure",
  /** The person stopped it. Not news. */
  "cancelled",
  /** Its process ended under it. */
  "interrupted",
]);
export type TurnVerdict = z.infer<typeof turnVerdict>;

/** A file change a tool call makes, for diffs on its card. */
export const toolEdit = z.object({
  path: z.string().min(1),
  /** The text replaced; empty for a new file. */
  oldText: z.string(),
  newText: z.string(),
  /**
   * The lines of the file the two texts start at, before and after the edit;
   * 0 for a file that wasn't there. Absent while the edit is only asked for.
   */
  startLine: z.object({ old: z.int().nonnegative(), new: z.int().nonnegative() }).optional(),
});
export type ToolEdit = z.infer<typeof toolEdit>;

const blockId = z.string().min(1);
const toolCallId = z.string().min(1);

/** What an agent adapter reports, in the order it happened. */
export const agentEvent = z.discriminatedUnion("type", [
  /** A turn began: the agent took a message. `turn` is Loom's name for it, which its changes to Pages keep. */
  z.object({ type: z.literal("turn-started"), turn: z.uuid().optional() }),
  /** More of a text or thinking block that is still streaming. */
  z.object({
    type: z.literal("text-delta"),
    blockId,
    kind: z.enum(["text", "thinking"]),
    text: z.string(),
  }),
  /** A finished text or thinking block; it replaces its deltas. */
  z.object({
    type: z.literal("text"),
    blockId,
    kind: z.enum(["text", "thinking"]),
    text: z.string(),
  }),
  z.object({
    type: z.literal("tool-call"),
    toolCallId,
    /** Set on calls a subagent makes, naming the call that started it. */
    parentToolCallId: toolCallId.optional(),
    name: z.string().min(1),
    input: z.record(z.string(), z.unknown()),
    edits: z.array(toolEdit).optional(),
  }),
  z.object({
    type: z.literal("tool-result"),
    toolCallId,
    isError: z.boolean(),
    output: z.string(),
    /** What the call changed, with its place in the file; it replaces the call's own edits. */
    edits: z.array(toolEdit).optional(),
    /** The Pages a tool of Loom's own found, read or changed, in its order; empty when it found none. */
    pages: z.array(toolPage).optional(),
    /** How many Pages a search found in all; `pages` has at most a part of them at once. */
    found: z.int().nonnegative().optional(),
  }),
  /** The Session waits for the person. */
  z.object({ type: z.literal("waiting"), waitingPoint }),
  /** The agent no longer waits on this point (its turn stopped, or its process
   * ended); it can't be answered any more. */
  z.object({
    type: z.literal("waiting-withdrawn"),
    waitingId,
    reason: z.enum(["turn-ended", "process-ended"]),
  }),
  z.object({
    type: z.literal("turn-ended"),
    verdict: turnVerdict,
    /** Why it failed, for `failure`. */
    error: z.string().optional(),
  }),
  /** Something worth telling the person that is not part of the conversation. */
  z.object({
    type: z.literal("notice"),
    level: z.enum(["info", "warning", "error"]),
    text: z.string().min(1),
  }),
  /** The agent's process is gone; the session takes no more messages. */
  z.object({ type: z.literal("ended"), error: z.string().optional() }),
]);
export type AgentEvent = z.infer<typeof agentEvent>;
export type AgentEventType = AgentEvent["type"];
