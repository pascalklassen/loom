// The Claude adapter: Claude Code through the Agent SDK, behind the neutral
// agent seam. This directory is the only place the SDK may be imported; the
// agent-sdk ratchet holds that.
//
// Each session is one SDK query with streamed input, running the user's own
// CLI as the root of a process tree. The SDK's messages become neutral events;
// its `canUseTool` callbacks become Waiting points.

import { randomUUID } from "node:crypto";
import {
  query,
  type CanUseTool,
  type PermissionMode as ClaudePermissionMode,
  type PermissionResult,
  type PermissionUpdate,
  type Query,
  type SDKMessage,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import {
  questionWaitingPoint,
  type AgentEvent,
  type PermissionMode,
  type ProviderHandle,
  type ToolSet,
  type WaitingAnswer,
  type WaitingPoint,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  AgentCallError,
  declinedWithoutWords,
  type AgentAdapter,
  type CompleteSpec,
  type AgentDefinition,
  type AgentImage,
  type AgentOption,
  type AgentSession,
  type AnswerOutcome,
  type OffLimits,
  type PromptFile,
  type SendOutcome,
  type StartSpec,
} from "../agent.ts";
import { approvalTitle, toolEdits } from "../tool-calls.ts";
import {
  approvalOptions,
  checkAnswer,
  commandApprovalOptions,
  onceApprovalOptions,
} from "../waiting-points.ts";
import {
  cleanEnvironment,
  type ProcessTree,
  type TreeProcess,
} from "../../processes/process-tree.ts";
import { checkClaudeVersion } from "./claude-cli.ts";
import { resultEdits } from "./claude-edits.ts";
import { claudeSpawner } from "./claude-spawn.ts";
import { conversationsIn } from "./kept-conversations.ts";
import { allowed, loomServer, resultPages } from "./loom-server.ts";
import { allowsOnlyTheCommand, leavingOpen, readRule, SessionRules } from "./session-rules.ts";
import { toolSetHooks, toolSetOptions } from "./tool-sets.ts";
import { websiteHook, websiteRule } from "./websites.ts";
import { saidBy } from "../../settings/spoken-error.ts";

export const claudeAgentDefinition: AgentDefinition = {
  id: "claude",
  transport: "claude-sdk",
  label: "Claude Code",
  capabilities: { steering: "queue", imagePrompts: true, resume: true },
};

export interface ClaudeAdapterOptions {
  /** The user's installed CLI (see `findClaudeExecutable`). */
  executable: string;
  tree: ProcessTree;
  /** How long a closing CLI gets to run its `SessionEnd` hooks. */
  graceMs?: number;
  /** Added to the CLI's cleaned environment. */
  env?: Record<string, string>;
  /** What is closed to every Session, but for what is `readable` to it; asked again with each message. */
  offLimits?: () => readonly OffLimits[];
  /**
   * Where Sessions run that open no files. What Claude Code keeps of them is off limits
   * too: they have read Pages that others may not see.
   */
  emptyFolder?: string;
}

/** What no Session may open, asked for anew each time. */
const closedTo =
  ({ offLimits = () => [], emptyFolder, env }: ClaudeAdapterOptions) =>
  (): readonly OffLimits[] => [
    ...offLimits(),
    ...(emptyFolder === undefined ? [] : conversationsIn(emptyFolder, env)),
  ];

export function claudeAdapter(options: ClaudeAdapterOptions): AgentAdapter {
  let versionChecked: Promise<string> | undefined;
  /** By conversation, so a resumed one keeps them. */
  const rules = new Map<string, SessionRules>();
  const checkVersion = async () => {
    // Once per adapter; a failed check is tried again next time.
    versionChecked ??= checkClaudeVersion(options.executable, options.tree, options.env);
    try {
      await versionChecked;
    } catch (error) {
      versionChecked = undefined;
      throw error;
    }
  };
  return {
    definition: claudeAgentDefinition,
    async start(spec, emit) {
      await checkVersion();
      const nativeId = spec.resume?.nativeId ?? randomUUID();
      const sessionRules = rules.get(nativeId) ?? new SessionRules();
      rules.set(nativeId, sessionRules);
      return new ClaudeSession(nativeId, sessionRules, spec, emit, options);
    },
    async complete(spec) {
      await checkVersion();
      // One that came meanwhile is told to nobody again.
      spec.signal?.throwIfAborted();
      return complete(spec, options);
    },
  };
}

/**
 * One model call through the CLI: no tools, no settings, no MCP servers, and
 * nothing written to the person's session history.
 */
async function complete(spec: CompleteSpec, options: ClaudeAdapterOptions): Promise<string> {
  const abortController = new AbortController();
  const abort = () => abortController.abort(spec.signal?.reason);
  spec.signal?.addEventListener("abort", abort, { once: true });
  const spawn = claudeSpawner(options.tree, options.graceMs);
  let root: TreeProcess | undefined;
  const call = query({
    prompt: spec.prompt,
    options: {
      pathToClaudeCodeExecutable: options.executable,
      cwd: spec.cwd,
      env: { ...cleanEnvironment(), ...options.env },
      abortController,
      tools: [],
      settingSources: [],
      mcpServers: {},
      strictMcpConfig: true,
      persistSession: false,
      maxTurns: 1,
      ...(spec.model ? { model: spec.model } : {}),
      spawnClaudeCodeProcess: (spawnOptions) => {
        root = spawn(spawnOptions);
        return root;
      },
    },
  });
  try {
    for await (const message of call) {
      if (message.type !== "result") continue;
      if (!message.is_error && "result" in message) return message.result;
      const reason =
        ("errors" in message && message.errors.length > 0 ? message.errors.join("\n") : "") ||
        `Claude Code ended the call with ${message.subtype}.`;
      throw new AgentCallError(() => reason);
    }
    throw new AgentCallError(() => t("refused.chats.claudeNoAnswer"));
  } catch (error) {
    if (error instanceof AgentCallError) throw error;
    throw new AgentCallError(() => saidBy(error));
  } finally {
    spec.signal?.removeEventListener("abort", abort);
    call.close();
    await root?.exited;
  }
}

/** Tools that need the person's own answer, which full access never gives. */
const interactiveTools = new Set(["AskUserQuestion", "ExitPlanMode"]);

function claudeMode(mode: PermissionMode): ClaudePermissionMode | undefined {
  switch (mode) {
    case "own":
      return undefined;
    case "ask":
      return "default";
    case "accept-edits":
      return "acceptEdits";
    case "auto":
      return "auto";
    case "full-access":
      return "bypassPermissions";
  }
}

/** The person's messages, as the SDK's streamed input. */
class Inbox implements AsyncIterable<SDKUserMessage> {
  #queued: SDKUserMessage[] = [];
  #waiting: ((result: IteratorResult<SDKUserMessage>) => void) | null = null;

  push(text: string, images: readonly AgentImage[], files: readonly PromptFile[]): void {
    const message: SDKUserMessage = {
      type: "user",
      message: {
        role: "user",
        // Images and files go as blocks after the words, as the Messages API takes them.
        content:
          images.length + files.length === 0
            ? text
            : [
                { type: "text", text },
                ...images.map((image) => ({
                  type: "image" as const,
                  source: {
                    type: "base64" as const,
                    media_type: image.mediaType,
                    data: image.data,
                  },
                })),
                ...files.map((file) => ({
                  type: "document" as const,
                  title: file.name,
                  source:
                    file.kind === "pdf"
                      ? {
                          type: "base64" as const,
                          media_type: "application/pdf" as const,
                          data: file.data,
                        }
                      : {
                          type: "text" as const,
                          media_type: "text/plain" as const,
                          data: file.text,
                        },
                })),
              ],
      },
      parent_tool_use_id: null,
      origin: { kind: "human" },
    };
    const waiting = this.#waiting;
    this.#waiting = null;
    if (waiting) waiting({ value: message, done: false });
    else this.#queued.push(message);
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const message = this.#queued.shift();
        if (message) return Promise.resolve({ value: message, done: false });
        return new Promise((resolve) => (this.#waiting = resolve));
      },
    };
  }
}

interface Pending {
  point: WaitingPoint;
  toolName: string;
  input: Record<string, unknown>;
  suggestions: PermissionUpdate[] | undefined;
  settle(result: PermissionResult): void;
}

/** A tool result's content as text. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: { type?: string; text?: string }) =>
      part.type === "text" ? (part.text ?? "") : `[${part.type ?? "content"}]`,
    )
    .join("\n");
}

class ClaudeSession implements AgentSession {
  readonly handle: ProviderHandle;
  readonly #emitEvent: (event: AgentEvent) => void;
  readonly #inbox = new Inbox();
  readonly #query: Query;
  readonly #pump: Promise<void>;
  #root: TreeProcess | undefined;
  #mode: PermissionMode;
  #busy = false;
  #stopRequested = false;
  #closing = false;
  #ended = false;
  #turnEndWaiters: (() => void)[] = [];
  #pending = new Map<string, Pending>();
  readonly #rules: SessionRules;
  readonly #offLimits: () => readonly OffLimits[];
  readonly #toolSet: ToolSet;
  /** Whether Loom sees to it that a website is asked about; it is Claude Code's to do otherwise. */
  readonly #asksOfWebsites: boolean;
  /** Loom's own tools, and reading its copies of a message's files: neither asks. */
  readonly #allowed: readonly string[];
  /** What the CLI was last told is off limits, as JSON. */
  #closedOff: string;
  /** The streaming message and block, which name the blocks of `assistant` messages. */
  #stream = { messageId: "", index: 0 };

  constructor(
    nativeId: string,
    rules: SessionRules,
    spec: StartSpec,
    emit: (event: AgentEvent) => void,
    options: ClaudeAdapterOptions,
  ) {
    this.handle = {
      transport: claudeAgentDefinition.transport,
      agent: claudeAgentDefinition.id,
      nativeId,
    };
    this.#rules = rules;
    const closed = closedTo(options);
    this.#offLimits = () => leavingOpen(closed(), spec.readable);
    const offLimits = this.#offLimits();
    this.#closedOff = JSON.stringify(offLimits);
    this.#toolSet = spec.toolSet;
    this.#asksOfWebsites = spec.toolSet !== "everything";
    this.#allowed = [
      ...(spec.tools ? allowed(spec.tools) : []),
      ...(spec.readable ? [readRule(spec.readable)] : []),
    ];
    const looms = spec.tools && loomServer(spec.tools);
    const hooks = [
      ...toolSetHooks(spec.toolSet),
      ...(this.#asksOfWebsites ? [websiteHook(spec.cwd, (rule) => rules.allowsRule(rule))] : []),
      ...(looms?.hooks ?? []),
    ];
    this.#emitEvent = emit;
    this.#mode = spec.permissionMode;
    const spawn = claudeSpawner(options.tree, options.graceMs);
    this.#query = query({
      prompt: this.#inbox,
      options: {
        pathToClaudeCodeExecutable: options.executable,
        cwd: spec.cwd,
        env: { ...cleanEnvironment(), ...options.env },
        includePartialMessages: true,
        // Lets a later setOption switch to full access.
        allowDangerouslySkipPermissions: true,
        ...toolSetOptions(spec.toolSet),
        ...rules.startOptions(
          claudeMode(spec.permissionMode),
          spec.toolSet,
          offLimits,
          this.#allowed,
        ),
        ...(looms ? { mcpServers: looms.mcpServers } : {}),
        ...(hooks.length > 0 ? { hooks: { PreToolUse: hooks } } : {}),
        ...(spec.model ? { model: spec.model } : {}),
        ...(spec.reasoning ? { effort: spec.reasoning } : {}),
        // Without any, a Session has no system prompt of its own (the SDK's default). Not
        // recorded, or a resumed conversation would keep to those it began with.
        ...(spec.instructions
          ? {
              systemPrompt: {
                type: "custom" as const,
                prompt: spec.instructions,
                snapshot: false,
              },
            }
          : {}),
        // Claude Code would tell a resumed conversation of the tools as they were with its
        // first message. A newer Loom's do more, and refuse what they don't know. While
        // nothing changed, the same words go out, so the model's cache holds (tried on
        // CLI 2.1.358). What Loom says of its tools as a whole stays as it was first said.
        extraArgs: { "system-prompt-snapshot": "off" },
        // Loom picks the id of a new conversation, so it is known before the CLI runs.
        ...(spec.resume ? { resume: nativeId } : { sessionId: nativeId }),
        canUseTool: this.#canUseTool,
        spawnClaudeCodeProcess: (spawnOptions) => {
          const child = spawn(spawnOptions);
          this.#root = child;
          return child;
        },
      },
    });
    this.#pump = this.#run();
  }

  async send(
    text: string,
    images: readonly AgentImage[] = [],
    files: readonly PromptFile[] = [],
  ): Promise<SendOutcome> {
    try {
      await this.#closeOff();
    } catch (error) {
      console.error("[claude] Loom's own files couldn't be closed off:", error);
      return "rejected";
    }
    if (this.#closing || this.#ended) return "rejected";
    this.#inbox.push(text, images, files);
    this.#startTurn();
    return "accepted";
  }

  /** Closes what became off limits since the CLI was last told. */
  async #closeOff(): Promise<void> {
    const offLimits = this.#offLimits();
    const closedOff = JSON.stringify(offLimits);
    if (closedOff === this.#closedOff) return;
    // It replaces the `permissions` the CLI started with, so all of them go along.
    const permissions = this.#rules.permissions(this.#toolSet, offLimits, this.#allowed);
    await this.#query.applyFlagSettings({ permissions });
    this.#closedOff = closedOff;
  }

  async answer(waitingId: string, answer: WaitingAnswer): Promise<AnswerOutcome> {
    const pending = this.#pending.get(waitingId);
    if (!pending) return "not-open";
    const chosen = checkAnswer(pending.point, answer);
    this.#pending.delete(waitingId);
    pending.settle(this.#reply(pending, chosen, answer));
    return "answered";
  }

  async setOption(option: AgentOption): Promise<void> {
    if (option.key === "model") return this.#query.setModel(option.value);
    if (option.key === "reasoning") {
      // The rest of what the CLI was told this way, its `permissions`, stays.
      return this.#query.applyFlagSettings({ effortLevel: option.value });
    }
    this.#mode = option.value;
    this.#rules.modePicked();
    await this.#query.setPermissionMode(claudeMode(option.value) ?? "default");
  }

  async stop(): Promise<void> {
    if (!this.#busy || this.#ended) return;
    this.#stopRequested = true;
    const ended = new Promise<void>((resolve) => this.#turnEndWaiters.push(resolve));
    await this.#query.interrupt();
    await ended;
  }

  async close(): Promise<void> {
    if (!this.#closing) {
      this.#closing = true;
      this.#withdrawAll("process-ended");
      this.#query.close();
    }
    await this.#pump;
    await this.#root?.exited;
  }

  #emit(event: AgentEvent): void {
    if (!this.#ended) this.#emitEvent(event);
  }

  /** Marks a turn as running; any output while idle means one began. */
  #startTurn(): void {
    if (this.#busy) return;
    this.#busy = true;
    this.#emit({ type: "turn-started" });
  }

  #endTurn(event: Extract<AgentEvent, { type: "turn-ended" }>, anotherFollows = false): void {
    if (!this.#busy) return;
    this.#withdrawAll("turn-ended");
    this.#emit(event);
    this.#stopRequested = false;
    this.#busy = false;
    for (const wake of this.#turnEndWaiters.splice(0)) wake();
    if (anotherFollows) this.#startTurn();
  }

  #withdrawAll(reason: "turn-ended" | "process-ended"): void {
    for (const [id, pending] of this.#pending) {
      this.#pending.delete(id);
      this.#emit({ type: "waiting-withdrawn", waitingId: id, reason });
      pending.settle({ behavior: "deny", message: "Withdrawn.", interrupt: true });
    }
  }

  async #run(): Promise<void> {
    let error: string | undefined;
    try {
      for await (const message of this.#query) this.#translate(message);
    } catch (failure) {
      if (!this.#closing) error = failure instanceof Error ? failure.message : String(failure);
    }
    this.#withdrawAll("process-ended");
    this.#endTurn({ type: "turn-ended", verdict: this.#closing ? "cancelled" : "interrupted" });
    this.#emit(error === undefined ? { type: "ended" } : { type: "ended", error });
    this.#ended = true;
  }

  #translate(message: SDKMessage): void {
    switch (message.type) {
      case "stream_event": {
        if (message.parent_tool_use_id) return;
        const event = message.event;
        if (event.type === "message_start")
          this.#stream = { messageId: event.message.id, index: 0 };
        else if (event.type === "content_block_start") this.#stream.index = event.index;
        else if (event.type === "content_block_delta") {
          this.#startTurn();
          const blockId = `${this.#stream.messageId}:${event.index}`;
          if (event.delta.type === "text_delta") {
            this.#emit({ type: "text-delta", blockId, kind: "text", text: event.delta.text });
          } else if (event.delta.type === "thinking_delta" && event.delta.thinking) {
            this.#emit({
              type: "text-delta",
              blockId,
              kind: "thinking",
              text: event.delta.thinking,
            });
          }
        }
        return;
      }
      case "assistant": {
        this.#startTurn();
        const { id, content } = message.message;
        const parent = message.parent_tool_use_id;
        for (const [position, block] of content.entries()) {
          // A streamed message arrives one block at a time, inside its block's stream events.
          const index =
            content.length === 1 && id === this.#stream.messageId ? this.#stream.index : position;
          const blockId = `${id}:${index}`;
          if (block.type === "text" && !parent) {
            this.#emit({ type: "text", blockId, kind: "text", text: block.text });
          } else if (block.type === "thinking" && block.thinking && !parent) {
            this.#emit({ type: "text", blockId, kind: "thinking", text: block.thinking });
          } else if (block.type === "tool_use") {
            const input = (block.input ?? {}) as Record<string, unknown>;
            const edits = toolEdits(block.name, input);
            this.#emit({
              type: "tool-call",
              toolCallId: block.id,
              name: block.name,
              input,
              ...(parent ? { parentToolCallId: parent } : {}),
              ...(edits ? { edits } : {}),
            });
          }
        }
        return;
      }
      case "user": {
        const content = message.message.content;
        if (!Array.isArray(content)) return;
        const edits = resultEdits(message.tool_use_result);
        const about = resultPages(message.tool_use_result);
        for (const block of content) {
          if (block.type !== "tool_result") continue;
          this.#emit({
            type: "tool-result",
            toolCallId: block.tool_use_id,
            isError: block.is_error === true,
            output: resultText(block.content),
            ...(edits ? { edits } : {}),
            ...about,
          });
        }
        return;
      }
      case "result": {
        const anotherFollows = (message.queued_turn_count ?? 0) > 0;
        if (this.#stopRequested) {
          this.#endTurn({ type: "turn-ended", verdict: "cancelled" }, anotherFollows);
        } else if (message.is_error) {
          const reason =
            ("errors" in message && message.errors.length > 0
              ? message.errors.join("\n")
              : "result" in message
                ? message.result
                : "") || `Claude Code ended the turn with ${message.subtype}.`;
          this.#endTurn({ type: "turn-ended", verdict: "failure", error: reason }, anotherFollows);
        } else {
          this.#endTurn({ type: "turn-ended", verdict: "success" }, anotherFollows);
        }
        return;
      }
      default:
        return;
    }
  }

  readonly #canUseTool: CanUseTool = (toolName, input, options) => {
    if (this.#rules.denies(toolName)) {
      return Promise.resolve({ behavior: "deny", message: declinedWithoutWords });
    }
    if (this.#rules.allows(toolName, input)) {
      return Promise.resolve({ behavior: "allow", updatedInput: input });
    }
    // Loom's own tools are allowed, so one is here by a rule of the person's to ask, or
    // because it asks another website.
    const isLooms = options.mcpServer?.source === "sdk";
    if (isLooms && this.#rules.allowsTool(toolName)) {
      return Promise.resolve({ behavior: "allow", updatedInput: input });
    }
    const interactive =
      isLooms ||
      interactiveTools.has(toolName) ||
      (options as { requiresUserInteraction?: boolean }).requiresUserInteraction === true;
    if (!interactive && this.#mode === "full-access") {
      return Promise.resolve({ behavior: "allow", updatedInput: input });
    }
    if (this.#closing || this.#ended) {
      return Promise.resolve({ behavior: "deny", message: "The Session is closing." });
    }
    this.#startTurn();

    const website = this.#asksOfWebsites ? websiteRule(toolName, input) : undefined;
    const suggestions: PermissionUpdate[] | undefined = website
      ? [{ type: "addRules", rules: [website], behavior: "allow", destination: "session" }]
      : options.suggestions;

    const id = randomUUID();
    const questions =
      toolName === "AskUserQuestion"
        ? questionWaitingPoint.shape.questions.safeParse(input.questions)
        : null;
    const point: WaitingPoint = questions?.success
      ? { kind: "question", id, toolCallId: options.toolUseID, questions: questions.data }
      : {
          kind: "approval",
          id,
          toolCallId: options.toolUseID,
          toolName,
          title: options.title ?? approvalTitle(options.displayName ?? toolName, input),
          input,
          options:
            website === null
              ? onceApprovalOptions
              : allowsOnlyTheCommand(input, suggestions)
                ? commandApprovalOptions
                : approvalOptions,
        };

    return new Promise<PermissionResult>((resolve) => {
      const withdraw = () => {
        if (!this.#pending.delete(id)) return;
        this.#emit({ type: "waiting-withdrawn", waitingId: id, reason: "turn-ended" });
        resolve({ behavior: "deny", message: "Withdrawn." });
      };
      options.signal.addEventListener("abort", withdraw, { once: true });
      this.#pending.set(id, {
        point,
        toolName,
        input,
        suggestions,
        settle: (result) => {
          options.signal.removeEventListener("abort", withdraw);
          resolve(result);
        },
      });
      this.#emit({ type: "waiting", waitingPoint: point });
    });
  };

  #reply(
    pending: Pending,
    chosen: ReturnType<typeof checkAnswer>,
    answer: WaitingAnswer,
  ): PermissionResult {
    if (pending.point.kind === "question") {
      return { behavior: "allow", updatedInput: { ...pending.input, answers: chosen } };
    }
    const feedback = answer.kind === "option" ? answer.feedback : undefined;
    const intent = "intent" in chosen ? chosen.intent : "reject_once";
    switch (intent) {
      case "allow_once":
        return { behavior: "allow", updatedInput: pending.input };
      case "allow_always":
        return {
          behavior: "allow",
          updatedInput: pending.input,
          updatedPermissions: this.#rules.allow(
            pending.toolName,
            pending.input,
            pending.suggestions,
          ),
        };
      case "reject_always":
        this.#rules.deny(pending.toolName);
        return { behavior: "deny", message: feedback ?? declinedWithoutWords };
      default:
        return { behavior: "deny", message: feedback ?? declinedWithoutWords };
    }
  }
}
