// The agent seam: what an agent is to the rest of the server. An adapter starts
// sessions; a session takes messages and answers, and reports neutral events.
// Code above the seam never sees an agent's own protocol.

import type {
  AgentCapabilities,
  AgentEvent,
  ImageMediaType,
  PermissionMode,
  ProviderHandle,
  Reasoning,
  ToolSet,
  WaitingAnswer,
} from "@loom/contract";
import { t } from "@loom/language";
import type { AgentTools } from "./agent-tool.ts";
import { SpokenError } from "../settings/spoken-error.ts";

export interface AgentDefinition {
  /** The agent, as provider handles name it: `claude`, `fake`. */
  id: string;
  /** The adapter's protocol, as provider handles name it. */
  transport: string;
  /** The agent's name as people know it. */
  label: string;
  capabilities: AgentCapabilities;
}

export interface StartSpec {
  /** The folder the agent works in. */
  cwd: string;
  permissionMode: PermissionMode;
  /**
   * Which of its own tools the agent has. A resumed conversation is told again,
   * and nothing the person or their settings say adds to it.
   */
  toolSet: ToolSet;
  /** A model id the agent knows; its default when absent. */
  model?: string;
  /** How much it reasons; what its own settings say when absent. */
  reasoning?: Reasoning;
  /** Continues that conversation; a new one starts without it. */
  resume?: ProviderHandle;
  /**
   * What the person wants of every chat like this one. It holds until the agent ends: a
   * resumed conversation is told what counts then, and keeps to nothing it was told before.
   */
  instructions?: string;
  /**
   * Loom's own tools, beside those the agent has. They aren't part of a
   * conversation, so a resumed one is given them again. None of them asks the
   * person first, but for a rule of the person's own.
   */
  tools?: AgentTools;
  /**
   * A folder outside `cwd` that it may read without asking: what the person sent with
   * their messages. It stays open where all folders beside it are `OffLimits`.
   */
  readable?: string;
}

/** Files no agent may open, whatever its permission mode: Loom's own. */
export interface OffLimits {
  /** An absolute path. */
  folder: string;
  /** What in it, as patterns a `.gitignore` there would hold. */
  files: readonly string[];
}

/** An image sent with a message: its kind and its bytes in base64. */
export interface AgentImage {
  mediaType: ImageMediaType;
  data: string;
}

/** A file whose content goes with a message, for an agent that opens none: a PDF's bytes in base64, or text. */
export type PromptFile = { name: string } & (
  | { kind: "pdf"; data: string }
  | { kind: "text"; text: string }
);

/** Whether the agent took a message. `unknown` means it may have: never resend
 * one automatically. */
export type SendOutcome = "accepted" | "rejected" | "unknown";

/** `not-open` when the Waiting point was answered, withdrawn, or never existed. */
export type AnswerOutcome = "answered" | "not-open";

export type AgentOption =
  | { key: "permissionMode"; value: PermissionMode }
  | { key: "model"; value: string }
  /** From the next message on, at the latest. Null for the model's own default. */
  | { key: "reasoning"; value: Reasoning | null };

export interface AgentSession {
  /** Known from the start, so a crash right after it loses nothing. */
  readonly handle: ProviderHandle;
  /** Sends the person's message, with its images when it has any (an agent
   * whose `imagePrompts` is false gets none) and what is in its files. A turn starts, or, with
   * `steering: "queue"`, the message waits for the running one. */
  send(
    text: string,
    images?: readonly AgentImage[],
    files?: readonly PromptFile[],
  ): Promise<SendOutcome>;
  /** Settles a Waiting point. Throws `AgentAnswerError` for an answer that
   * doesn't fit it (an unknown option, answers to an approval). */
  answer(waitingId: string, answer: WaitingAnswer): Promise<AnswerOutcome>;
  setOption(option: AgentOption): Promise<void>;
  /** Stops the running turn; its open Waiting points are withdrawn. The
   * session stays open. */
  stop(): Promise<void>;
  /** Ends the session and its process tree. Settles when the process is gone. */
  close(): Promise<void>;
}

/** One prompt for one model call, outside any Session. */
export interface CompleteSpec {
  /** The folder the agent runs in; it reads nothing there. */
  cwd: string;
  prompt: string;
  /** A model id the agent knows; its default when absent. */
  model?: string;
  /** Ends the call early; it then throws. */
  signal?: AbortSignal;
}

export interface AgentAdapter {
  readonly definition: AgentDefinition;
  /** Starts a session that reports to `emit`. Throws `AgentStartError` when
   * the agent can't run (missing, too old). */
  start(spec: StartSpec, emit: (event: AgentEvent) => void): Promise<AgentSession>;
  /**
   * One model call: the prompt's answer as text, with no tools, nothing
   * remembered and no Session (drafting a commit message). Throws
   * `AgentStartError` when the agent can't run, and `AgentCallError` when the
   * call fails.
   */
  complete(spec: CompleteSpec): Promise<string>;
}

export class AgentCallError extends SpokenError {
  override name = "AgentCallError";
}

export class AgentStartError extends SpokenError {
  override name = "AgentStartError";
}

/** A Session's set of tools that this Loom doesn't know: to guess would be to give it too much. */
export class UnknownToolSetError extends AgentStartError {
  constructor() {
    super(() => t("refused.chats.newerLoom"));
  }
}

export class AgentAnswerError extends SpokenError {
  override name = "AgentAnswerError";
}

/** The dismissal sent with a declined approval when the person gave no words,
 * so the agent stops rather than trying another way or asking again. */
export const declinedWithoutWords = "The person declined this. End your turn and wait for them.";
