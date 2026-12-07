// The agent seam (docs/decisions/agent-processes.md): what an agent is to the
// rest of the server. An adapter starts sessions; a session takes messages and
// answers, and reports neutral events. Code above the seam never sees an
// agent's own protocol.

import type {
  AgentCapabilities,
  AgentEvent,
  PermissionMode,
  ProviderHandle,
  WaitingAnswer,
} from "@loom/contract";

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
  /** A model id the agent knows; its default when absent. */
  model?: string;
  /** Continues that conversation; a new one starts without it. */
  resume?: ProviderHandle;
}

/** Whether the agent took a message. `unknown` means it may have: never resend
 * one automatically. */
export type SendOutcome = "accepted" | "rejected" | "unknown";

/** `not-open` when the Waiting point was answered, withdrawn, or never existed. */
export type AnswerOutcome = "answered" | "not-open";

export type AgentOption =
  | { key: "permissionMode"; value: PermissionMode }
  | { key: "model"; value: string };

export interface AgentSession {
  /** Known from the start, so a crash right after it loses nothing. */
  readonly handle: ProviderHandle;
  /** Sends the person's message. A turn starts, or, with `steering: "queue"`,
   * the message waits for the running one. */
  send(text: string): Promise<SendOutcome>;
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

export interface AgentAdapter {
  readonly definition: AgentDefinition;
  /** Starts a session that reports to `emit`. Throws `AgentStartError` when
   * the agent can't run (missing, too old). */
  start(spec: StartSpec, emit: (event: AgentEvent) => void): Promise<AgentSession>;
}

export class AgentStartError extends Error {
  override name = "AgentStartError";
}

export class AgentAnswerError extends Error {
  override name = "AgentAnswerError";
}

/** The dismissal sent with a declined approval when the person gave no words,
 * so the agent stops rather than trying another way or asking again. */
export const declinedWithoutWords = "The person declined this. End your turn and wait for them.";
