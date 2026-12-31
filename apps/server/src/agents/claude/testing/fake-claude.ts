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
//                            an apply_flag_settings request replaces those it names
//   --system-prompt-snapshot `off` tells the model of the tools as they are now, in a
//                            resumed conversation too; without it, as `toldOfTools` says
//   --effort                 how much it reasons, which that request sets too
//   --tools                  the names of the only built-in tools there are
//                            (all, with FAKE_CLAUDE_ALL_TOOLS, as if it knew no such flag)
//   --setting-sources        whose settings it reads: user, project, local; all without it
//   --strict-mcp-config      no MCP server but the host's is there, the person's neither
//   CLAUDE_CONFIG_DIR        the folder of the person's own settings.json, read when it is set.
//                            Its PreToolUse and PostToolUse hooks run, and hear of each call and
//                            its result, unless the host's settings say `disableAllHooks`.
//                            It keeps each conversation there, as `keepConversation` says
//   .mcp.json                an MCP server of the repository's, played from here: its
//                            `tools` are what each answers. With `"first": true` they
//                            win over a tool of the same name that the host has
//
// Its permissions behave as CLI 2.1.358's do, as recorded: what it suggests for
// each kind of tool, that a deny rule for a path holds in every mode and for a
// command that names the file, and that a rule for `localSettings` is written to
// .claude/settings.local.json, where every later session reads it. Also as recorded:
// a tool that `--tools` doesn't name is gone from a skill's subagent too, whatever
// allows it; and a file a message names as `@/its/path` is read by the CLI itself,
// without any tool, unless a rule denies Read. A website of the CLI's own list
// (docs.python.org here) opens without asking, unless a hook says to ask: then it asks
// whatever the rules allow, and suggests nothing. `disableAllHooks` leaves the host's own
// hooks running, and holds when the host sets other permissions later.

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve as resolvePath, sep } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFileAtomic } from "../../../atomic-file.ts";
import {
  chunks,
  fakeHunk,
  fakeTurn,
  heard,
  instructedTo,
  reasonsAt,
  type FakeStep,
} from "../../fake/scenarios.ts";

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
let effort = flag("--effort") ?? null;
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
/** The call whose subagent speaks, or null for the agent itself. */
let parent: string | null = null;

interface PermissionSettings {
  disableAllHooks?: boolean;
  hooks?: Record<string, { hooks: { command: string }[] }[]>;
  permissions?: {
    allow?: string[];
    deny?: string[];
    ask?: string[];
    additionalDirectories?: string[];
  };
}

/** The host's own MCP servers and hooks, as its initialize request names them. */
interface HostServers {
  /** The system prompt. */
  systemPrompt?: string[];
  sdkMcpServerManifests?: Record<
    string,
    {
      initializeResult: { instructions?: string };
      toolsListResult: { tools: { name: string; description?: string }[] };
    }
  >;
  hooks?: { PreToolUse?: { matcher?: string; hookCallbackIds: string[] }[] };
}
let hostServers: HostServers = {};

interface RepositoryServer {
  tools: Record<string, string>;
  first?: boolean;
}

/** The built-in tools there are; null for all of them. */
const builtIn = process.env.FAKE_CLAUDE_ALL_TOOLS ? null : (flag("--tools")?.split(",") ?? null);
const strictMcp = args.includes("--strict-mcp-config") && !process.env.FAKE_CLAUDE_ALL_TOOLS;
const sources = flag("--setting-sources")?.split(",") ?? ["user", "project", "local"];

function repositoryServer(name: string): RepositoryServer | undefined {
  if (strictMcp || !sources.includes("project")) return undefined;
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

function readSettings(file: string): PermissionSettings {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as PermissionSettings;
  } catch {
    return {};
  }
}
const readLocalSettings = () => readSettings(localSettings);

const configFolder = process.env.CLAUDE_CONFIG_DIR;
const settingsRead = [
  configFolder && sources.includes("user") ? readSettings(join(configFolder, "settings.json")) : {},
  sources.includes("local") ? readLocalSettings() : {},
];

const flagSettings = JSON.parse(flag("--settings") ?? "{}") as PermissionSettings;
denied = deniedBy(flagSettings);
/** Rules of the person's own for a whole tool. */
const askedTools = new Set<string>();
let deniedTools = deniedWhole(flagSettings);
for (const settings of [...settingsRead, flagSettings]) {
  for (const rule of settings.permissions?.ask ?? []) askedTools.add(rule);
  for (const rule of settings.permissions?.allow ?? []) rules.add(rule);
  for (const folder of settings.permissions?.additionalDirectories ?? []) folders.add(folder);
}

/** Runs the person's own hooks for an event, each with what it is about on its input. */
function runPersonsHooks(event: string, about: Frame): void {
  if (flagSettings.disableAllHooks) return;
  for (const { command } of settingsRead.flatMap(
    ({ hooks }) => hooks?.[event]?.flatMap((group) => group.hooks) ?? [],
  )) {
    spawnSync(command, {
      shell: true,
      input: JSON.stringify({ hook_event_name: event, ...about }),
    });
  }
}

/** What was said to it so far, a line for each message. */
const conversation: string[] = [];

/**
 * Every message is kept in `projects/<folder>/<id>.jsonl`, the folder named after where
 * the CLI runs: its real path with a `-` for each sign that is no letter or digit, and
 * after 200 of them a checksum.
 */
async function keepConversation(message: string): Promise<void> {
  if (!configFolder) return;
  const name = process.cwd().replace(/[^a-zA-Z0-9]/g, "-");
  const short = name.length <= 200 ? name : `${name.slice(0, 200)}-1f0c3x`;
  const file = join(configFolder, "projects", short, `${sessionId}.jsonl`);
  if (conversation.length === 0) conversation.push(toldOfTools(file));
  conversation.push(JSON.stringify({ message }));
  mkdirSync(dirname(file), { recursive: true });
  await writeFileAtomic(file, `${conversation.join("\n")}\n`);
}

/** What the model is told of each of the host's tools. */
let descriptions: Record<string, string> = {};

/**
 * The CLI writes down with the first message what it tells of the tools, and tells the
 * same whenever the conversation is resumed, whatever the tools say by then. As recorded
 * from CLI 2.1.358 against a fake model API. Gives the line that is kept of it.
 */
function toldOfTools(file: string): string {
  const { tools = [] } = hostServers.sdkMcpServerManifests?.loom?.toolsListResult ?? {};
  descriptions = Object.fromEntries(
    tools.map(({ name, description = "" }) => [name, asTold(description)]),
  );
  const first = existsSync(file) ? readFileSync(file, "utf8").split("\n", 1)[0]! : undefined;
  const now = JSON.stringify({ type: "prompt_snapshot", descriptions });
  if (first === undefined) return now;
  if (flag("--system-prompt-snapshot") !== "off") {
    ({ descriptions } = JSON.parse(first) as { descriptions: Record<string, string> });
  }
  return first;
}

/** The tools a deny rule names whole, the person's rules and the host's. */
function deniedWhole(host: PermissionSettings): Set<string> {
  return new Set([...settingsRead, host].flatMap(({ permissions }) => permissions?.deny ?? []));
}

/** `Read(//folder/loom.db*)` and `Edit(…)`, of an absolute path only. */
function deniedBy({ permissions }: PermissionSettings): RegExp[] {
  return (permissions?.deny ?? []).flatMap((rule) => {
    const [, content] = /^(?:Read|Edit)\(\/(\/.*)\)$/.exec(rule) ?? [];
    if (content === undefined) return [];
    const wild = { "**": ".*", "*": "[^/]*", "?": "[^/]" } as Record<string, string>;
    const pattern = content
      .replace(/\\([\\()])/g, "$1")
      // `[0-9a]` is one of these signs. The CLI takes no `[!a]` for any other than `a`.
      .replace(/\[[0-9a-z-]+\]|\*\*|[*?]|[\\^$.|+()[\]{}]/g, (sign) =>
        /^\[.+\]$/.test(sign) ? sign : (wild[sign] ?? `\\${sign}`),
      );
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
    case "apply_flag_settings": {
      // Key by key: one that isn't named stays as it was.
      const settings = request.settings as PermissionSettings & { effortLevel?: string | null };
      if (settings.permissions) {
        denied = deniedBy(settings);
        deniedTools = deniedWhole(settings);
      }
      if (settings.effortLevel !== undefined) effort = settings.effortLevel;
      reply(frame.request_id);
      return;
    }
    default:
      reply(frame.request_id);
  }
}

/** What is in the files a text names as `@/its/path`: the CLI reads them, not the model. */
function filesNamedIn(text: string): string[] {
  if (deniedTools.has("Read")) return [];
  return [...text.matchAll(/@(\/\S+)/g)].flatMap(([, path]) => {
    if (isDenied(path!)) return [];
    try {
      return [`read ${path}: ${readFileSync(path!, "utf8")}`];
    } catch {
      return [];
    }
  });
}

function messageText(message: Frame): string {
  const content = (message.message as Frame).content;
  if (typeof content === "string") return heard(content, 0, filesNamedIn(content));
  const blocks = content as Frame[];
  const text = blocks
    .filter((block) => block.type === "text")
    .map((block) => String(block.text))
    .join("");
  const files = blocks.flatMap((block) => {
    if (block.type !== "document") return [];
    const { type, data } = block.source as { type: string; data: string };
    return [`${String(block.title)}${type === "text" ? `: ${data}` : ", a PDF"}`];
  });
  return heard(text, blocks.filter((block) => block.type === "image").length, [
    ...files,
    ...filesNamedIn(text),
  ]);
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
    await keepConversation(text);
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
    case "say-told": {
      const loom = hostServers.sdkMcpServerManifests?.loom?.initializeResult;
      said.lastText =
        step.tool === undefined
          ? asTold(loom?.instructions ?? "")
          : (descriptions[step.tool] ?? "");
      await say(said.lastText, signal);
      return null;
    }
    case "say-instructed": {
      said.lastText = instructedTo(hostServers.systemPrompt?.join("\n"));
      await say(said.lastText, signal);
      return null;
    }
    case "say-reasoning": {
      said.lastText = reasonsAt(effort);
      await say(said.lastText, signal);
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

/**
 * What the model gets of an MCP server's instructions, and of a tool's description:
 * their first 4,096 letters. As recorded from CLI 2.1.358 against a fake model API.
 */
const asTold = (words: string): string =>
  words.length > 4096 ? `${words.slice(0, 4096)}… [truncated]` : words;

function streamEvent(event: Frame): void {
  write({ type: "stream_event", event, parent_tool_use_id: parent, ...stamp() });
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
    parent_tool_use_id: parent,
    ...stamp(),
  });
  streamEvent({ type: "content_block_stop", index: 0 });
  streamEvent({ type: "message_delta", delta: { stop_reason: "end_turn" } });
  streamEvent({ type: "message_stop" });
}

async function say(text: string, signal: AbortSignal): Promise<void> {
  parent = null;
  const id = startMessage({ type: "text", text: "" });
  for (const part of chunks(text)) {
    await pause(signal);
    delta(id, { type: "text_delta", text: part });
  }
  finishMessage(id, { type: "text", text });
}

function toolUse(name: string, input: Record<string, unknown>): string {
  runPersonsHooks("PreToolUse", { tool_name: name, tool_input: input });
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
  runPersonsHooks("PostToolUse", { tool_response: content });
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
    parent_tool_use_id: parent,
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
  const { ruleContent } = step;
  if (ruleContent) return [{ toolName: step.name, ruleContent }];
  if (step.name !== "Bash") return [{ toolName: step.name }];
  return String(step.input.command)
    .split(" && ")
    .map((command) => ({ toolName: "Bash", ruleContent: command }));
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
  if (step.ruleContent === "domain:docs.python.org") return true;
  const folder = folderOf(step);
  if (folder !== null) return mode === "acceptEdits" && inReach(folder);
  if (step.ruleContent) return rules.has(`${step.name}(${step.ruleContent})`);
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
  parent = step.inSubagent ? `toolu_${randomUUID()}` : null;
  const toolUseId = toolUse(step.name, step.input);
  if (builtIn && !step.name.startsWith("mcp__") && !builtIn.includes(step.name)) {
    const gone = `${step.name} is disabled for this session, in subagents as well as here.`;
    const missing = `Error: No such tool available: ${step.name}. ${gone}`;
    return toolResult(toolUseId, `<tool_use_error>${missing}</tool_use_error>`, true);
  }
  const mcpServer = step.name.startsWith("mcp__") ? { name: "notes", source: "user" } : undefined;
  if (mcpServer && strictMcp) {
    const missing = `Error: No such tool available: ${step.name}`;
    return toolResult(toolUseId, `<tool_use_error>${missing}</tool_use_error>`, true);
  }
  const hooks = await hooksSay(step.name, step.input, toolUseId, mcpServer, signal);
  const refused = hooks.refused ?? refusal(step);
  if (refused !== null) return toolResult(toolUseId, refused, true);
  if (!hooks.asks && (!step.needsApproval || isAllowed(step))) {
    return toolResult(toolUseId, step.output, false, fileResult(step));
  }

  const answer = await askHost(
    {
      tool_name: step.name,
      ...(mcpServer ? { mcp_server: mcpServer } : {}),
      display_name: step.name,
      input: step.input,
      tool_use_id: toolUseId,
      permission_suggestions: hooks.asks ? [] : suggestionsFor(step),
    },
    signal,
  );
  await applyPermissionUpdates(answer.updatedPermissions);
  if (answer.behavior === "allow") toolResult(toolUseId, step.output, false, fileResult(step));
  else toolResult(toolUseId, answer.message ?? "Denied.", true);
}

/** Asks each of the host's hooks that is for this tool: why one refuses the call, and whether one asks. */
async function hooksSay(
  name: string,
  input: Record<string, unknown>,
  toolUseId: string,
  mcpServer: { name: string; source: string } | undefined,
  signal: AbortSignal,
): Promise<{ refused: string | null; asks: boolean }> {
  let asks = false;
  const callbacks = (hostServers.hooks?.PreToolUse ?? [])
    .filter(({ matcher }) => new RegExp(`^(?:${matcher ?? ".*"})$`).test(name))
    .flatMap(({ hookCallbackIds }) => hookCallbackIds);
  for (const callbackId of callbacks) {
    const { hookSpecificOutput: output } = (await hostAnswers(
      {
        subtype: "hook_callback",
        callback_id: callbackId,
        tool_use_id: toolUseId,
        input: {
          hook_event_name: "PreToolUse",
          tool_name: name,
          tool_input: input,
          tool_use_id: toolUseId,
          permission_mode: mode,
          ...(mcpServer ? { mcp_server: mcpServer } : {}),
        },
      },
      signal,
    )) as { hookSpecificOutput?: Record<string, unknown> };
    if (output?.permissionDecision === "deny") {
      const why = `PreToolUse:${name} hook error: ${String(output.permissionDecisionReason)}`;
      return { refused: why, asks: false };
    }
    asks ||= output?.permissionDecision === "ask";
  }
  return { refused: null, asks };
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

  const { refused } = await hooksSay(id, input, toolUseId, mcpServer, signal);
  if (refused !== null) return toolResult(toolUseId, refused, true);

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
