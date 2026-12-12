// A stand-in for the Claude Code CLI, for the Claude adapter's tests. It speaks
// the stream-json protocol the Agent SDK drives (frames as recorded from CLI
// 2.1.336 in plan step 4.1) and plays the scripted turns of
// fake/scenarios.ts. fake-claude.mjs starts it, since the SDK runs only `.js`
// and `.mjs` files with Node; Node strips this file's types itself, so it uses
// only erasable TypeScript.
//
//   --version                prints FAKE_CLAUDE_VERSION, or 2.1.336
//   --session-id, --resume   the conversation's id
//   --permission-mode        default, acceptEdits, bypassPermissions, …

import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { chunks, fakeTurn, heard, type FakeStep } from "../../fake/scenarios.ts";

type Frame = Record<string, unknown>;
type PermissionReply = {
  behavior: "allow" | "deny";
  message?: string;
  updatedInput?: Record<string, unknown>;
  updatedPermissions?: Array<Record<string, unknown>>;
};

const args = process.argv.slice(2);

function flag(name: string): string | undefined {
  for (const [index, arg] of args.entries()) {
    if (arg === name) return args[index + 1];
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return undefined;
}

if (args.includes("--version")) {
  process.stdout.write(`${process.env.FAKE_CLAUDE_VERSION ?? "2.1.336"} (Claude Code)\n`);
  process.exit(0);
}

const sessionId = flag("--session-id") ?? flag("--resume") ?? randomUUID();
let mode = flag("--permission-mode") ?? "default";
const ruled = new Map<string, "allow" | "deny">();
const queue: string[] = [];
const permissionWaiters = new Map<string, (reply: PermissionReply) => void>();
let turn: AbortController | null = null;
let draining = false;
let initSent = false;

const write = (frame: Frame) => process.stdout.write(`${JSON.stringify(frame)}\n`);
const stamp = () => ({ session_id: sessionId, uuid: randomUUID() });
const pause = (signal: AbortSignal) => sleep(2, undefined, { signal });

function reply(requestId: unknown, response: Frame = {}): void {
  write({
    type: "control_response",
    response: { subtype: "success", request_id: requestId, response },
  });
}

function onControlRequest(frame: Frame): void {
  const request = frame.request as Frame;
  switch (request.subtype) {
    case "initialize":
      reply(frame.request_id, {
        commands: [],
        agents: [],
        models: [],
        account: {},
        pid: process.pid,
        claude_code_version: "2.1.336",
        pending_permission_requests: [],
      });
      return;
    case "interrupt":
      turn?.abort();
      reply(frame.request_id, { still_queued: [] });
      return;
    case "set_permission_mode":
      mode = String(request.mode);
      reply(frame.request_id);
      return;
    default:
      reply(frame.request_id);
  }
}

function messageText(message: Frame): string {
  const content = (message.message as Frame).content;
  if (typeof content === "string") return content;
  const blocks = content as Frame[];
  const text = blocks
    .filter((block) => block.type === "text")
    .map((block) => String(block.text))
    .join("");
  return heard(text, blocks.filter((block) => block.type === "image").length);
}

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (!line.trim()) return;
  const frame = JSON.parse(line) as Frame;
  if (frame.type === "control_request") onControlRequest(frame);
  else if (frame.type === "control_response") {
    const response = frame.response as Frame;
    const waiter = permissionWaiters.get(String(response.request_id));
    permissionWaiters.delete(String(response.request_id));
    waiter?.(response.response as PermissionReply);
  } else if (frame.type === "user") {
    queue.push(messageText(frame));
    if (!draining) void drain();
  }
});
lines.on("close", () => process.exit(0));

async function drain(): Promise<void> {
  draining = true;
  for (let text = queue.shift(); text !== undefined; text = queue.shift()) {
    const controller = new AbortController();
    turn = controller;
    if (!initSent) {
      initSent = true;
      write({
        type: "system",
        subtype: "init",
        cwd: process.cwd(),
        tools: [],
        mcp_servers: [],
        model: "fake",
        permissionMode: mode,
        claude_code_version: "2.1.336",
        ...stamp(),
      });
    }
    let failure: string | null = null;
    let lastText = "";
    try {
      const said = { lastAnswer: "", lastText: "" };
      for (const step of fakeTurn(text)) {
        failure = await play(step, said, controller.signal);
        if (failure !== null) break;
      }
      lastText = said.lastText;
    } catch (error) {
      if (!controller.signal.aborted) throw error;
      write({
        type: "user",
        message: {
          role: "user",
          content: [{ type: "text", text: "[Request interrupted by user]" }],
        },
        parent_tool_use_id: null,
        ...stamp(),
      });
      result({
        subtype: "error_during_execution",
        is_error: true,
        errors: [],
        terminal_reason: "aborted_streaming",
      });
      continue;
    } finally {
      turn = null;
    }
    result(
      failure === null
        ? { subtype: "success", is_error: false, result: lastText, terminal_reason: "completed" }
        : {
            subtype: "error_during_execution",
            is_error: true,
            errors: [failure],
            terminal_reason: "completed",
          },
    );
  }
  draining = false;
}

function result(fields: Frame): void {
  write({
    type: "result",
    num_turns: 1,
    duration_ms: 0,
    duration_api_ms: 0,
    total_cost_usd: 0,
    usage: {},
    modelUsage: {},
    permission_denials: [],
    stop_reason: fields.is_error ? null : "end_turn",
    queued_turn_count: queue.length,
    ...fields,
    ...stamp(),
  });
}

/** Plays one step; returns the failure it ends the turn with, or null. */
async function play(
  step: FakeStep,
  said: { lastAnswer: string; lastText: string },
  signal: AbortSignal,
): Promise<string | null> {
  switch (step.kind) {
    case "say":
      await say(step.text, signal);
      said.lastText = step.text;
      return null;
    case "say-answer": {
      const text = `You chose ${said.lastAnswer}.`;
      await say(text, signal);
      said.lastText = text;
      return null;
    }
    case "stream-until-stopped": {
      const id = startMessage({ type: "text", text: "" });
      for (let count = 1; ; count++) {
        await pause(signal);
        delta(id, { type: "text_delta", text: `${count} ` });
      }
    }
    case "fail":
      return step.error;
    case "tool":
      await tool(step, signal);
      return null;
    case "question":
      said.lastAnswer = await question(step, signal);
      return null;
  }
}

function streamEvent(event: Frame): void {
  write({ type: "stream_event", event, parent_tool_use_id: null, ...stamp() });
}

/** Starts a one-block assistant message; returns its id. */
function startMessage(block: Frame): string {
  const id = `msg_${randomUUID()}`;
  streamEvent({
    type: "message_start",
    message: { id, type: "message", role: "assistant", content: [] },
  });
  streamEvent({ type: "content_block_start", index: 0, content_block: block });
  return id;
}

function delta(_id: string, payload: Frame): void {
  streamEvent({ type: "content_block_delta", index: 0, delta: payload });
}

function finishMessage(id: string, block: Frame): void {
  write({
    type: "assistant",
    message: { id, type: "message", role: "assistant", content: [block] },
    parent_tool_use_id: null,
    ...stamp(),
  });
  streamEvent({ type: "content_block_stop", index: 0 });
  streamEvent({ type: "message_delta", delta: { stop_reason: "end_turn" } });
  streamEvent({ type: "message_stop" });
}

async function say(text: string, signal: AbortSignal): Promise<void> {
  const id = startMessage({ type: "text", text: "" });
  for (const part of chunks(text)) {
    await pause(signal);
    delta(id, { type: "text_delta", text: part });
  }
  finishMessage(id, { type: "text", text });
}

function toolUse(name: string, input: Record<string, unknown>): string {
  const toolUseId = `toolu_${randomUUID()}`;
  const block = { type: "tool_use", id: toolUseId, name, input };
  const id = startMessage({ ...block, input: {} });
  finishMessage(id, block);
  return toolUseId;
}

function toolResult(toolUseId: string, content: string, isError: boolean): void {
  write({
    type: "user",
    message: {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: toolUseId,
          content,
          ...(isError ? { is_error: true } : {}),
        },
      ],
    },
    parent_tool_use_id: null,
    ...stamp(),
  });
}

/** Asks the host through `can_use_tool`; a turn's abort cancels the request. */
function askHost(request: Frame, signal: AbortSignal): Promise<PermissionReply> {
  const requestId = randomUUID();
  write({
    type: "control_request",
    request_id: requestId,
    request: { subtype: "can_use_tool", ...request },
  });
  return new Promise((resolve, reject) => {
    const cancel = () => {
      permissionWaiters.delete(requestId);
      write({ type: "control_cancel_request", request_id: requestId });
      reject(new Error("Interrupted."));
    };
    signal.addEventListener("abort", cancel, { once: true });
    permissionWaiters.set(requestId, (answer) => {
      signal.removeEventListener("abort", cancel);
      resolve(answer);
    });
  });
}

function applyPermissionUpdates(updates: PermissionReply["updatedPermissions"]): void {
  for (const update of updates ?? []) {
    if (update.type === "setMode") mode = String(update.mode);
    if (update.type === "addRules") {
      for (const rule of update.rules as Array<{ toolName: string }>) {
        ruled.set(rule.toolName, update.behavior === "deny" ? "deny" : "allow");
      }
    }
  }
}

async function tool(step: Extract<FakeStep, { kind: "tool" }>, signal: AbortSignal): Promise<void> {
  const toolUseId = toolUse(step.name, step.input);
  const asks = step.needsApproval && mode !== "bypassPermissions" && !ruled.has(step.name);
  if (ruled.get(step.name) === "deny") return toolResult(toolUseId, "Denied by a rule.", true);
  if (!asks) return toolResult(toolUseId, step.output, false);

  const answer = await askHost(
    {
      tool_name: step.name,
      display_name: step.name,
      input: step.input,
      tool_use_id: toolUseId,
      permission_suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }],
    },
    signal,
  );
  applyPermissionUpdates(answer.updatedPermissions);
  if (answer.behavior === "allow") toolResult(toolUseId, step.output, false);
  else toolResult(toolUseId, answer.message ?? "Denied.", true);
}

async function question(
  step: Extract<FakeStep, { kind: "question" }>,
  signal: AbortSignal,
): Promise<string> {
  const input = {
    questions: [
      {
        question: step.question,
        header: step.header,
        multiSelect: false,
        options: step.options.map((label) => ({ label, description: `Choose ${label}` })),
      },
    ],
  };
  const toolUseId = toolUse("AskUserQuestion", input);
  const answer = await askHost(
    {
      tool_name: "AskUserQuestion",
      display_name: "AskUserQuestion",
      input,
      tool_use_id: toolUseId,
      requires_user_interaction: true,
    },
    signal,
  );
  const answers = (answer.updatedInput?.answers ?? {}) as Record<string, string>;
  const said = Object.entries(answers)
    .map(([asked, given]) => `"${asked}"="${given}"`)
    .join(", ");
  toolResult(toolUseId, `Your questions have been answered: ${said}.`, false);
  return Object.values(answers).join(", ");
}
