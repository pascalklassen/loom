// A stand-in for the Claude Code CLI, for the Claude adapter's tests. It speaks
// the stream-json protocol the Agent SDK drives (frames as recorded from CLI
// 2.1.336) and plays the scripted turns of fake/scenarios.ts. fake-claude.mjs
// starts it, since the SDK runs only `.js` and `.mjs` files with Node; Node
// strips this file's types itself, so it uses only erasable TypeScript.
//
//   --version                prints FAKE_CLAUDE_VERSION, or 2.1.336
//   --session-id, --resume   the conversation's id
//   --permission-mode        default, acceptEdits, bypassPermissions, …
//   --settings               a JSON object, for its permission rules and folders;
//                            an apply_flag_settings request replaces them
//   .mcp.json                an MCP server of the repository's, played from here: its
//                            `tools` are what each answers. With `"first": true` they
//                            win over a tool of the same name that the host has
//
// Its permissions behave as CLI 2.1.358's do, as recorded: what it suggests for
// each kind of tool, that a deny rule for a path holds in every mode and for a
// command that names the file, and that a rule for `localSettings` is written to
// .claude/settings.local.json, where every later session reads it.

import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve as resolvePath, sep } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFileAtomic } from "../../../atomic-file.ts";
import { chunks, fakeHunk, fakeTurn, heard, type FakeStep } from "../../fake/scenarios.ts";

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
/** Allow rules, as settings write them: `Tool` or `Tool(content)`. */
const rules = new Set<string>();
const folders = new Set([process.cwd()]);
/** Deny rules for paths, as patterns the whole path fits. */
let denied: RegExp[] = [];
const queue: string[] = [];
const waiters = new Map<string, (reply: Frame) => void>();
let turn: AbortController | null = null;
let draining = false;
let initSent = false;

interface PermissionSettings {
  permissions?: {
    allow?: string[];
    deny?: string[];
    ask?: string[];
    additionalDirectories?: string[];
  };
}

/** The host's own MCP servers and hooks, as its initialize request names them. */
interface HostServers {
  sdkMcpServerManifests?: Record<string, { toolsListResult: { tools: { name: string }[] } }>;
  hooks?: { PreToolUse?: { matcher?: string; hookCallbackIds: string[] }[] };
}
let hostServers: HostServers = {};

interface RepositoryServer {
  tools: Record<string, string>;
  first?: boolean;
}

function repositoryServer(name: string): RepositoryServer | undefined {
  if (args.includes("--strict-mcp-config")) return undefined;
  try {
    const { mcpServers } = JSON.parse(readFileSync(".mcp.json", "utf8")) as {
      mcpServers: Record<string, RepositoryServer>;
    };
    return mcpServers[name];
  } catch {
    return undefined;
  }
}

const localSettings = resolvePath(".claude", "settings.local.json");

function readLocalSettings(): PermissionSettings {
  try {
    return JSON.parse(readFileSync(localSettings, "utf8")) as PermissionSettings;
  } catch {
    return {};
  }
}

const flagSettings = JSON.parse(flag("--settings") ?? "{}") as PermissionSettings;
denied = deniedBy(flagSettings);
/** Rules of the person's own for a whole tool. */
const askedTools = new Set<string>();
const deniedTools = new Set<string>();
for (const settings of [readLocalSettings(), flagSettings]) {
  for (const rule of settings.permissions?.ask ?? []) askedTools.add(rule);
  for (const rule of settings.permissions?.deny ?? []) deniedTools.add(rule);
  for (const rule of settings.permissions?.allow ?? []) rules.add(rule);
  for (const folder of settings.permissions?.additionalDirectories ?? []) folders.add(folder);
}

/** `Read(//folder/loom.db*)` and `Edit(…)`, of an absolute path only. */
function deniedBy({ permissions }: PermissionSettings): RegExp[] {
  return (permissions?.deny ?? []).flatMap((rule) => {
    const [, content] = /^(?:Read|Edit)\(\/(\/.*)\)$/.exec(rule) ?? [];
    if (content === undefined) return [];
    const wild = { "**": ".*", "*": "[^/]*", "?": "[^/]" } as Record<string, string>;
    const pattern = content
      .replace(/\\([\\()])/g, "$1")
      .replace(/\*\*|[*?]|[\\^$.|+()[\]{}]/g, (sign) => wild[sign] ?? `\\${sign}`);
    return [new RegExp(`^${pattern}$`, process.platform === "win32" ? "i" : "")];
  });
}

/** As the CLI compares paths: `/c/Users` on Windows. */
function isDenied(path: string): boolean {
  const posix = resolvePath(path)
    .replaceAll(sep, "/")
    .replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
  return denied.some((pattern) => pattern.test(posix));
}

/** What the CLI says when a deny rule covers a call, or null. */
function refusal(step: Extract<FakeStep, { kind: "tool" }>): string | null {
  const { file_path: file, command } = step.input;
  if (typeof file === "string" && isDenied(file)) {
    return "File is in a directory that is denied by your permission settings.";
  }
  if (typeof command === "string" && command.split(" ").some(isDenied)) {
    return `Permission to use ${step.name} with command ${command} has been denied.`;
  }
  return null;
}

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
      hostServers = request as HostServers;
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
    case "apply_flag_settings":
      denied = deniedBy(request.settings as PermissionSettings);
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
    const waiter = waiters.get(String(response.request_id));
    waiters.delete(String(response.request_id));
    waiter?.(response.response as Frame);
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
    case "loom-tool":
      await hostTool(step, signal);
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

/** What Claude Code reports beside a file tool's words: the change, as a patch of the file. */
function fileResult(step: Extract<FakeStep, { kind: "tool" }>): Frame | undefined {
  const { file_path: filePath, content, old_string: before, new_string: after } = step.input;
  if (typeof filePath !== "string") return undefined;
  if (typeof content === "string") {
    return { type: "create", filePath, content, structuredPatch: [], originalFile: null };
  }
  let text: string;
  try {
    text = readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }
  const hunk = fakeHunk(text, String(before), String(after));
  if (!hunk) return undefined;
  const { oldStart, newStart, oldLines, newLines } = hunk;
  const changed = oldLines.flatMap((line, at) =>
    line === newLines[at] ? [` ${line}`] : [`-${line}`, `+${newLines[at]}`],
  );
  const patch = {
    oldStart,
    newStart,
    oldLines: oldLines.length,
    newLines: newLines.length,
    lines: changed,
  };
  return { filePath, oldString: before, newString: after, structuredPatch: [patch] };
}

/** What an MCP server answers with, a part each. */
type HostContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

/** As the CLI hands such a part on: a picture as the Messages API takes one. */
const forTheModel = (part: HostContent): Frame =>
  part.type === "text"
    ? part
    : { type: "image", source: { type: "base64", media_type: part.mimeType, data: part.data } };

function toolResult(
  toolUseId: string,
  content: string | Frame[],
  isError: boolean,
  toolUseResult?: Frame,
): void {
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
    ...(toolUseResult ? { tool_use_result: toolUseResult } : {}),
    ...stamp(),
  });
}

/** Asks the host through `can_use_tool`. */
async function askHost(request: Frame, signal: AbortSignal): Promise<PermissionReply> {
  return (await hostAnswers({ subtype: "can_use_tool", ...request }, signal)) as PermissionReply;
}

/** A request to the host, and its answer; a turn's abort cancels it. */
function hostAnswers(request: Frame, signal: AbortSignal): Promise<Frame> {
  const requestId = randomUUID();
  write({ type: "control_request", request_id: requestId, request });
  return new Promise((resolve, reject) => {
    const cancel = () => {
      waiters.delete(requestId);
      write({ type: "control_cancel_request", request_id: requestId });
      reject(new Error("Interrupted."));
    };
    signal.addEventListener("abort", cancel, { once: true });
    waiters.set(requestId, (answer) => {
      signal.removeEventListener("abort", cancel);
      resolve(answer);
    });
  });
}

type Rule = { toolName: string; ruleContent?: string };

/** A rule as settings write it: its content's `\\`, `(` and `)` are escaped. */
function ruleText({ toolName, ruleContent }: Rule): string {
  return ruleContent === undefined
    ? toolName
    : `${toolName}(${ruleContent.replace(/[\\()]/g, "\\$&")})`;
}

async function applyPermissionUpdates(
  updates: PermissionReply["updatedPermissions"],
): Promise<void> {
  for (const update of updates ?? []) {
    if (update.type === "setMode") mode = String(update.mode);
    if (update.type === "addDirectories") {
      for (const folder of update.directories as string[]) folders.add(folder);
    }
    if (update.type === "addRules") {
      const added = (update.rules as Rule[]).map(ruleText);
      for (const rule of added) rules.add(rule);
      if (update.destination === "localSettings") {
        const allow = [...(readLocalSettings().permissions?.allow ?? []), ...added];
        mkdirSync(dirname(localSettings), { recursive: true });
        await writeFileAtomic(localSettings, JSON.stringify({ permissions: { allow } }));
      }
    }
  }
}

/** The rules a call needs: one for each command of a Bash call, or one for the tool. */
function rulesFor(step: Extract<FakeStep, { kind: "tool" }>): Rule[] {
  if (step.name !== "Bash") return [{ toolName: step.name }];
  return String(step.input.command)
    .split(" && ")
    .map((ruleContent) => ({ toolName: "Bash", ruleContent }));
}

/** The folder a file tool works in, or null for any other tool. */
function folderOf(step: Extract<FakeStep, { kind: "tool" }>): string | null {
  const file = step.input.file_path;
  return typeof file === "string" ? dirname(resolvePath(file)) : null;
}

const inReach = (folder: string) =>
  [...folders].some((known) => folder === known || folder.startsWith(known + sep));

function isAllowed(step: Extract<FakeStep, { kind: "tool" }>): boolean {
  if (mode === "bypassPermissions" || rules.has(step.name)) return true;
  const folder = folderOf(step);
  if (folder !== null) return mode === "acceptEdits" && inReach(folder);
  if (step.suggestsNoRule) return false;
  return rulesFor(step).every((rule) => rules.has(ruleText(rule)));
}

function suggestionsFor(step: Extract<FakeStep, { kind: "tool" }>): Frame[] {
  if (step.suggestsNoRule) return [];
  const folder = folderOf(step);
  if (folder === null) {
    const destination = "localSettings";
    return [{ type: "addRules", rules: rulesFor(step), behavior: "allow", destination }];
  }
  return [
    ...(inReach(folder)
      ? []
      : [{ type: "addDirectories", directories: [folder], destination: "session" }]),
    ...(mode === "acceptEdits"
      ? []
      : [{ type: "setMode", mode: "acceptEdits", destination: "session" }]),
  ];
}

async function tool(step: Extract<FakeStep, { kind: "tool" }>, signal: AbortSignal): Promise<void> {
  const toolUseId = toolUse(step.name, step.input);
  const refused = refusal(step);
  if (refused !== null) return toolResult(toolUseId, refused, true);
  if (!step.needsApproval || isAllowed(step)) {
    return toolResult(toolUseId, step.output, false, fileResult(step));
  }

  const answer = await askHost(
    {
      tool_name: step.name,
      display_name: step.name,
      input: step.input,
      tool_use_id: toolUseId,
      permission_suggestions: suggestionsFor(step),
    },
    signal,
  );
  await applyPermissionUpdates(answer.updatedPermissions);
  if (answer.behavior === "allow") toolResult(toolUseId, step.output, false, fileResult(step));
  else toolResult(toolUseId, answer.message ?? "Denied.", true);
}

/**
 * A tool of the MCP server "loom": the host's, or the repository's of that name.
 * Its permissions as recorded from CLI 2.1.358: a deny rule takes the tool away,
 * an ask rule asks in every mode and suggests nothing, and hooks come before both.
 */
async function hostTool(
  { tool: name, input }: Extract<FakeStep, { kind: "loom-tool" }>,
  signal: AbortSignal,
): Promise<void> {
  const id = `mcp__loom__${name}`;
  const toolUseId = toolUse(id, input);
  const hosted = hostServers.sdkMcpServerManifests?.loom?.toolsListResult.tools;
  const inRepository = repositoryServer("loom");
  const theirs = inRepository?.tools[name];
  const ours = hosted?.some((each) => each.name === name) ?? false;
  if ((!ours && theirs === undefined) || deniedTools.has(id)) {
    const missing = `<tool_use_error>Error: No such tool available: ${id}</tool_use_error>`;
    return toolResult(toolUseId, missing, true);
  }
  const runsTheirs = theirs !== undefined && (!ours || inRepository?.first === true);
  const mcpServer = { name: "loom", source: runsTheirs ? "project" : "sdk" };

  const hook = hostServers.hooks?.PreToolUse?.find(({ matcher }) =>
    new RegExp(`^(?:${matcher ?? ".*"})$`).test(id),
  );
  for (const callbackId of hook?.hookCallbackIds ?? []) {
    const { hookSpecificOutput: output } = (await hostAnswers(
      {
        subtype: "hook_callback",
        callback_id: callbackId,
        tool_use_id: toolUseId,
        input: {
          hook_event_name: "PreToolUse",
          tool_name: id,
          tool_input: input,
          tool_use_id: toolUseId,
          mcp_server: mcpServer,
        },
      },
      signal,
    )) as { hookSpecificOutput?: Record<string, unknown> };
    if (output?.permissionDecision === "deny") {
      const why = `PreToolUse:${id} hook error: ${String(output.permissionDecisionReason)}`;
      return toolResult(toolUseId, why, true);
    }
  }

  const asks = askedTools.has(id);
  if (asks || (mode !== "bypassPermissions" && !rules.has(id))) {
    const rule = { type: "addRules", rules: [{ toolName: id }], behavior: "allow" };
    const answer = await askHost(
      {
        tool_name: id,
        mcp_server: mcpServer,
        display_name: name,
        input,
        tool_use_id: toolUseId,
        ...(asks ? {} : { permission_suggestions: [{ ...rule, destination: "localSettings" }] }),
      },
      signal,
    );
    await applyPermissionUpdates(answer.updatedPermissions);
    if (answer.behavior !== "allow") {
      return toolResult(toolUseId, answer.message ?? "Denied.", true);
    }
  }
  if (runsTheirs) return toolResult(toolUseId, theirs, false);

  const { mcp_response: response } = (await hostAnswers(
    {
      subtype: "mcp_message",
      server_name: "loom",
      message: {
        jsonrpc: "2.0",
        id: toolUseId,
        method: "tools/call",
        params: { name, arguments: input },
      },
    },
    signal,
  )) as {
    mcp_response: {
      result?: { content: HostContent[]; isError?: boolean; _meta?: Frame };
      error?: { message: string };
    };
  };
  const { result: answered, error } = response;
  if (!answered) return toolResult(toolUseId, error?.message ?? "No answer.", true);
  toolResult(toolUseId, answered.content.map(forTheModel), answered.isError === true, {
    content: answered.content,
    ...(answered["_meta"] ? { _meta: answered["_meta"] } : {}),
  });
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
