// The fake agent: plays the scripted turns of scenarios.ts in-process, as
// neutral events. Tests and end-to-end runs use it in place of Claude Code; it
// passes the same seam tests as the Claude adapter.

import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve as resolvePath } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  loomToolId,
  pageAddressOf,
  type AgentEvent,
  type LoomToolName,
  type PermissionMode,
  type Reasoning,
  type ToolEdit,
  type ToolSet,
  type WaitingAnswer,
  type WaitingPoint,
} from "@loom/contract";
import {
  AgentCallError,
  declinedWithoutWords,
  type AgentAdapter,
  type AgentDefinition,
  type AgentImage,
  type AgentOption,
  type AgentSession,
  type PromptFile,
  type AnswerOutcome,
  type SendOutcome,
  type StartSpec,
} from "../agent.ts";
import { callTool, type AgentTool } from "../agent-tool.ts";
import { writeFileAtomic } from "../../atomic-file.ts";
import { approvalTitle, toolEdits } from "../tool-calls.ts";
import { approvalOptions, checkAnswer, commandApprovalOptions } from "../waiting-points.ts";
import {
  chunks,
  fakeHunk,
  fakeTurn,
  heard,
  instructedTo,
  reasonsAt,
  type FakeStep,
} from "./scenarios.ts";

export const fakeAgentDefinition: AgentDefinition = {
  id: "fake",
  transport: "fake",
  label: "Fake agent",
  capabilities: { steering: "queue", imagePrompts: true, resume: true },
};

export interface FakeAdapterOptions {
  /** The pause between streamed chunks. */
  chunkDelayMs?: number;
}

export function fakeAdapter({ chunkDelayMs = 5 }: FakeAdapterOptions = {}): AgentAdapter {
  /** By conversation, so a resumed one keeps them; a restart of Loom forgets them. */
  const rulings = new Map<string, Rulings>();
  return {
    definition: fakeAgentDefinition,
    start: async (spec, emit) => {
      const nativeId = spec.resume?.nativeId ?? randomUUID();
      const ruled = rulings.get(nativeId) ?? new Map();
      rulings.set(nativeId, ruled);
      return new FakeSession(nativeId, ruled, spec, emit, chunkDelayMs);
    },
    complete: async ({ prompt, signal }) => {
      // A one-shot call has no tools: its turn's words are the answer.
      let answer = "";
      for (const step of fakeTurn(prompt)) {
        await sleep(chunkDelayMs, undefined, { signal });
        if (step.kind === "say") answer = step.text;
        else if (step.kind === "fail") throw new AgentCallError(() => step.error);
        else if (step.kind === "stream-until-stopped") {
          await new Promise((_, reject) =>
            signal?.addEventListener("abort", () => reject(signal.reason), { once: true }),
          );
        }
      }
      return answer;
    },
  };
}

/** Tools allowed or denied for the rest of a Session, and commands allowed alone. */
type Rulings = Map<string, "allow" | "deny">;

/** Why a turn was aborted. */
type AbortCause = "stop" | "close";

interface Pending {
  point: WaitingPoint;
  settle(answer: WaitingAnswer): void;
}

class FakeSession implements AgentSession {
  readonly handle;
  readonly #emit: (event: AgentEvent) => void;
  readonly #chunkDelayMs: number;
  /** Where an allowed Write or Edit lands. */
  readonly #cwd: string;
  readonly #tools: readonly AgentTool[];
  /** What came with them. */
  readonly #told: string;
  readonly #instructions: string | undefined;
  readonly #toolSet: ToolSet;
  #mode: PermissionMode;
  #reasoning: Reasoning | null;
  #queue: string[] = [];
  #draining: Promise<void> | null = null;
  #turn: { controller: AbortController; ended: Promise<void> } | null = null;
  #pending = new Map<string, Pending>();
  readonly #ruled: Rulings;
  #lastAnswer = "";
  /** The address of the first Page this turn made with Loom's tools. */
  #made: string | null = null;
  #closed = false;

  constructor(
    nativeId: string,
    ruled: Rulings,
    spec: StartSpec,
    emit: (event: AgentEvent) => void,
    chunkDelayMs: number,
  ) {
    this.handle = {
      transport: fakeAgentDefinition.transport,
      agent: fakeAgentDefinition.id,
      nativeId,
    };
    this.#ruled = ruled;
    this.#emit = emit;
    this.#chunkDelayMs = chunkDelayMs;
    this.#cwd = spec.cwd;
    this.#tools = spec.tools?.tools ?? [];
    this.#told = spec.tools?.instructions ?? "";
    this.#instructions = spec.instructions;
    this.#toolSet = spec.toolSet;
    this.#mode = spec.permissionMode;
    this.#reasoning = spec.reasoning ?? null;
  }

  async send(
    text: string,
    images: readonly AgentImage[] = [],
    files: readonly PromptFile[] = [],
  ): Promise<SendOutcome> {
    if (this.#closed) return "rejected";
    const read = files.map((file) =>
      file.kind === "text" ? `${file.name}: ${file.text}` : `${file.name}, a PDF`,
    );
    this.#queue.push(heard(text, images.length, read));
    this.#draining ??= this.#drain();
    return "accepted";
  }

  async answer(waitingId: string, answer: WaitingAnswer): Promise<AnswerOutcome> {
    const pending = this.#pending.get(waitingId);
    if (!pending) return "not-open";
    checkAnswer(pending.point, answer);
    pending.settle(answer);
    return "answered";
  }

  async setOption(option: AgentOption): Promise<void> {
    if (option.key === "permissionMode") this.#mode = option.value;
    if (option.key === "reasoning") this.#reasoning = option.value;
  }

  async stop(): Promise<void> {
    const turn = this.#turn;
    if (!turn) return;
    turn.controller.abort("stop" satisfies AbortCause);
    await turn.ended;
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#queue = [];
    this.#turn?.controller.abort("close" satisfies AbortCause);
    await this.#draining;
    this.#emit({ type: "ended" });
  }

  async #drain(): Promise<void> {
    for (let message = this.#queue.shift(); message !== undefined; message = this.#queue.shift()) {
      const controller = new AbortController();
      const ended = Promise.withResolvers<void>();
      this.#turn = { controller, ended: ended.promise };
      this.#made = null;
      this.#emit({ type: "turn-started" });
      try {
        const error = await this.#play(message, controller.signal);
        this.#emit(
          error === null
            ? { type: "turn-ended", verdict: "success" }
            : { type: "turn-ended", verdict: "failure", error },
        );
      } catch (error) {
        if (!controller.signal.aborted) throw error;
        this.#emit({ type: "turn-ended", verdict: "cancelled" });
      }
      this.#turn = null;
      ended.resolve();
    }
    this.#draining = null;
  }

  /** Plays one message's turn; returns the failure it ends in, or null. */
  async #play(message: string, signal: AbortSignal): Promise<string | null> {
    const turnId = randomUUID();
    for (const [index, step] of fakeTurn(message).entries()) {
      const blockId = `${turnId}:${index}`;
      const failure = await this.#step(step, blockId, signal);
      if (failure !== null) return failure;
    }
    return null;
  }

  #toldOf(tool: string | undefined): string {
    if (tool === undefined) return this.#told;
    return this.#tools.find(({ name }) => name === tool)?.description ?? "";
  }

  async #step(step: FakeStep, blockId: string, signal: AbortSignal): Promise<string | null> {
    switch (step.kind) {
      case "say":
        await this.#say(blockId, step.text, signal);
        return null;
      case "say-answer":
        await this.#say(blockId, `You chose ${this.#lastAnswer}.`, signal);
        return null;
      case "say-told":
        // At once: it is long, and nobody watches it come.
        this.#emit({ type: "text", blockId, kind: "text", text: this.#toldOf(step.tool) });
        return null;
      case "say-instructed":
        await this.#say(blockId, instructedTo(this.#instructions), signal);
        return null;
      case "say-reasoning":
        await this.#say(blockId, reasonsAt(this.#reasoning), signal);
        return null;
      case "stream-until-stopped":
        for (let count = 1; ; count++) {
          await sleep(this.#chunkDelayMs, undefined, { signal });
          this.#emit({ type: "text-delta", blockId, kind: "text", text: `${count} ` });
        }
      case "fail":
        return step.error;
      case "tool":
        await this.#tool(step, signal);
        return null;
      case "loom-tool":
        await this.#loomTool(step, signal);
        return null;
      case "question":
        await this.#question(step, signal);
        return null;
    }
  }

  async #say(blockId: string, text: string, signal: AbortSignal): Promise<void> {
    for (const part of chunks(text)) {
      await sleep(this.#chunkDelayMs, undefined, { signal });
      this.#emit({ type: "text-delta", blockId, kind: "text", text: part });
    }
    this.#emit({ type: "text", blockId, kind: "text", text });
  }

  async #tool(step: Extract<FakeStep, { kind: "tool" }>, signal: AbortSignal): Promise<void> {
    const toolCallId = randomUUID();
    const edits = toolEdits(step.name, step.input);
    this.#emit({
      type: "tool-call",
      toolCallId,
      name: step.name,
      input: step.input,
      ...(edits ? { edits } : {}),
      ...(step.inSubagent ? { parentToolCallId: randomUUID() } : {}),
    });

    if (!this.#has(step.name)) {
      const output = `No such tool available: ${step.name}`;
      this.#emit({ type: "tool-result", toolCallId, isError: true, output });
      return;
    }

    const { ruling, feedback } = await this.#rulingOn(step, toolCallId, signal);
    const applied = ruling === "allow" ? await this.#apply(step) : {};
    this.#emit(
      ruling === "allow"
        ? applied.failure
          ? { type: "tool-result", toolCallId, isError: true, output: applied.failure }
          : {
              type: "tool-result",
              toolCallId,
              isError: false,
              output: step.output,
              ...(applied.edits ? { edits: applied.edits } : {}),
            }
        : {
            type: "tool-result",
            toolCallId,
            isError: true,
            output: feedback ?? declinedWithoutWords,
          },
    );
  }

  /** Whether a call may run: by what was ruled before, else by asking. */
  async #rulingOn(
    step: Omit<Extract<FakeStep, { kind: "tool" }>, "kind" | "output">,
    toolCallId: string,
    signal: AbortSignal,
  ): Promise<{ ruling: "allow" | "deny"; feedback?: string | undefined }> {
    const options = step.suggestsNoRule ? commandApprovalOptions : approvalOptions;
    const alone = step.suggestsNoRule ? String(step.input.command) : step.ruleContent;
    const allowing = alone === undefined ? step.name : `${step.name}: ${alone}`;
    let ruling = this.#ruled.get(step.name) ?? this.#ruled.get(allowing) ?? null;
    let feedback: string | undefined;
    if (ruling === null && (!step.needsApproval || this.#mode === "full-access")) ruling = "allow";
    if (ruling === null) {
      const answer = await this.#wait(
        {
          kind: "approval",
          id: randomUUID(),
          toolCallId,
          toolName: step.name,
          title: approvalTitle(step.name, step.input),
          input: step.input,
          options,
        },
        signal,
      );
      const option = options.find(
        (candidate) => answer.kind === "option" && candidate.id === answer.optionId,
      );
      const allowed = option?.intent === "allow_once" || option?.intent === "allow_always";
      ruling = allowed ? "allow" : "deny";
      if (option?.intent === "allow_always") this.#ruled.set(allowing, "allow");
      if (option?.intent === "reject_always") this.#ruled.set(step.name, "deny");
      if (answer.kind === "option") feedback = answer.feedback;
    }
    return { ruling, feedback };
  }

  /** Whether a tool that isn't Loom's own is in the Session's set. */
  #has(name: string): boolean {
    if (this.#toolSet === "pages-and-web") {
      return name === "WebFetch" || name.startsWith("mcp__notes__");
    }
    return this.#toolSet === "everything";
  }

  /** Calls one of Loom's own tools, which only asks where it asks another website. */
  async #loomTool(
    step: Extract<FakeStep, { kind: "loom-tool" }>,
    signal: AbortSignal,
  ): Promise<void> {
    const name = step.tool;
    const written = JSON.stringify(step.input).replaceAll(
      "/pages/made",
      this.#made ?? "/pages/made",
    );
    const input = JSON.parse(written) as Record<string, unknown>;
    const toolCallId = randomUUID();
    const id = loomToolId(name as LoomToolName);
    this.#emit({ type: "tool-call", toolCallId, name: id, input });
    const tool = this.#tools.find((candidate) => candidate.name === name);
    if (tool?.asks) {
      const { ruling, feedback } = await this.#rulingOn(
        { name: id, input, needsApproval: true },
        toolCallId,
        signal,
      );
      if (ruling === "deny") {
        const output = feedback ?? declinedWithoutWords;
        this.#emit({ type: "tool-result", toolCallId, isError: true, output });
        return;
      }
    }
    const {
      isError,
      text,
      images = [],
      ...about
    } = tool
      ? await callTool(tool, input)
      : { isError: true, text: `No such tool available: ${id}` };
    const pages = "pages" in about ? about.pages : undefined;
    const made = pages?.find(({ change }) => change?.type === "created");
    if (made) this.#made ??= pageAddressOf(made.id);
    this.#emit({
      type: "tool-result",
      toolCallId,
      isError,
      // A picture as the Claude adapter notes one.
      output: [text, ...images.map(() => "[image]")].join("\n"),
      ...about,
    });
  }

  /** Makes an allowed Write or Edit real in the working folder. Returns what it changed, or why it failed. */
  async #apply(
    step: Extract<FakeStep, { kind: "tool" }>,
  ): Promise<{ edits?: ToolEdit[]; failure?: string }> {
    const { file_path: file, content, old_string: before, new_string: after } = step.input;
    if (typeof file !== "string") return {};
    const path = resolvePath(this.#cwd, file);
    try {
      if (step.name === "Write" && typeof content === "string") {
        await mkdir(dirname(path), { recursive: true });
        await writeFileAtomic(path, content);
        const startLine = { old: 0, new: 1 };
        return { edits: [{ path: file, oldText: "", newText: content, startLine }] };
      } else if (step.name === "Edit" && typeof before === "string" && typeof after === "string") {
        const text = await readFile(path, "utf8");
        const hunk = fakeHunk(text, before, after);
        if (!hunk) return { failure: `${file} doesn't contain the text to replace.` };
        await writeFileAtomic(path, text.replace(before, after));
        return {
          edits: [
            {
              path: file,
              oldText: `${hunk.oldLines.join("\n")}\n`,
              newText: `${hunk.newLines.join("\n")}\n`,
              startLine: { old: hunk.oldStart, new: hunk.newStart },
            },
          ],
        };
      }
      return {};
    } catch (error) {
      return { failure: `${file}: ${(error as Error).message}` };
    }
  }

  async #question(
    step: Extract<FakeStep, { kind: "question" }>,
    signal: AbortSignal,
  ): Promise<void> {
    const toolCallId = randomUUID();
    const question = {
      question: step.question,
      header: step.header,
      multiSelect: false,
      options: step.options.map((label) => ({ label })),
    };
    this.#emit({
      type: "tool-call",
      toolCallId,
      name: "AskUserQuestion",
      input: { questions: [question] },
    });
    const answer = await this.#wait(
      { kind: "question", id: randomUUID(), toolCallId, questions: [question] },
      signal,
    );
    const answers = answer.kind === "answers" ? answer.answers : {};
    this.#lastAnswer = Object.values(answers).join(", ");
    const said = Object.entries(answers)
      .map(([asked, given]) => `"${asked}"="${given}"`)
      .join(", ");
    this.#emit({
      type: "tool-result",
      toolCallId,
      isError: false,
      output: `Your questions have been answered: ${said}.`,
    });
  }

  /** Opens a Waiting point and settles with its answer; rejects when the turn
   * is aborted, withdrawing the point first. */
  #wait(point: WaitingPoint, signal: AbortSignal): Promise<WaitingAnswer> {
    return new Promise((resolve, reject) => {
      const withdraw = () => {
        this.#pending.delete(point.id);
        const cause = signal.reason as AbortCause;
        this.#emit({
          type: "waiting-withdrawn",
          waitingId: point.id,
          reason: cause === "close" ? "process-ended" : "turn-ended",
        });
        reject(new Error(`The turn was aborted (${cause}).`));
      };
      if (signal.aborted) return withdraw();
      signal.addEventListener("abort", withdraw, { once: true });
      this.#pending.set(point.id, {
        point,
        settle: (answer) => {
          signal.removeEventListener("abort", withdraw);
          this.#pending.delete(point.id);
          resolve(answer);
        },
      });
      this.#emit({ type: "waiting", waitingPoint: point });
    });
  }
}
