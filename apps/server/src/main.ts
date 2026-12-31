// The one entry of the Loom server, the same under Electron's utilityProcess
// and plain Node.
//
//   main [--port <n>] [--data-dir <dir>] [--web-root <dir>] [--dev-origin <origin>]...
//        [--agent claude|fake] [--worktree-root <dir>] [--public-origin <https origin>]...
//        [--clock <ISO time>] [--web <JSON>]
//
// The data folder holds loom.db and cache.db; LOOM_DATA_DIR sets it where
// flags can't be passed (the Docker image), and it defaults to the desktop app's.
// `--agent fake` runs Sessions with the scripted fake agent, for tests and
// end-to-end runs; LOOM_AGENT sets the same where flags can't be passed.
// `--worktree-root` (or LOOM_WORKTREE_ROOT) moves Worktrees from
// `<home>/loom/worktrees` unless the person set a root in Settings.
// `--clock` starts the server at another time, which its parent moves by
// message (clock.ts). `--web` names what stands in for the web when pictures are
// fetched from it (attachments/web.ts). Both are for tests, and only in dev builds.
// `--public-origin` (or LOOM_PUBLIC_ORIGIN, comma-separated) names the
// `https:` origin Tailscale Serve or a proxy reaches this server at; Settings
// can add more. A bad one stops the server from starting.
//
// Under a parent (Electron `parentPort`, or Node IPC) it reports
// `{type: "ready", port, secret}` and answers login-code requests. Without one
// it prints a sign-in link. When another live server holds the data folder,
// or the database can't be backed up before an update changes it, it reports
// `{type: "refused", reason}` (or prints the reason) and exits with 3.

import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { hostToServer, type ServerToHost } from "@loom/contract";
import { agentChoices, type AgentChoice } from "./agents/agent-choice.ts";
import { webFrom } from "./attachments/web.ts";
import { UpdateStoppedError } from "./backups/backups.ts";
import { SettableClock } from "./clock.ts";
import { buildAt } from "./crashes/build.ts";
import { defaultDataDir } from "./data-dir.ts";
import { InterruptPolicy } from "./interrupt.ts";
import { githubToken } from "./git/github-token.ts";
import { adoptLoginShellPath } from "./login-shell.ts";
import { drawnByHost } from "./blocks/drawing.ts";
import { startLoomServer } from "./server.ts";
import { DataDirInUseError } from "./server-file.ts";
import { inKeptLanguage, keptLanguage } from "./settings/kept-language.ts";
import { originProblem } from "./public-origin.ts";

/** Replaced with `false` in production builds; source runs count as dev. */
declare const LOOM_DEV_BUILD: boolean | undefined;
const devBuild = typeof LOOM_DEV_BUILD === "undefined" ? true : LOOM_DEV_BUILD;

interface ElectronParentPort {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: unknown }) => void): void;
}

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "0" },
    "data-dir": { type: "string" },
    "web-root": { type: "string" },
    "dev-origin": { type: "string", multiple: true, default: [] },
    agent: { type: "string" },
    "worktree-root": { type: "string" },
    "public-origin": { type: "string", multiple: true, default: [] },
    clock: { type: "string" },
    web: { type: "string" },
  },
  strict: true,
});

const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65_535) fail(`Bad --port: ${values.port}`);
const devOrigins = values["dev-origin"];
if (devOrigins.length > 0 && !devBuild) fail("--dev-origin exists only in dev builds.");
for (const origin of devOrigins) {
  const url = URL.canParse(origin) ? new URL(origin) : null;
  if (url?.origin !== origin || url.protocol !== "http:") fail(`Bad --dev-origin: ${origin}`);
}

if (values.clock !== undefined && !devBuild) fail("--clock exists only in dev builds.");
const clockStart = values.clock === undefined ? null : Date.parse(values.clock);
if (Number.isNaN(clockStart)) fail(`Bad --clock: ${values.clock}`);
const testClock = clockStart === null ? null : new SettableClock(clockStart);

if (values.web !== undefined && !devBuild) fail("--web exists only in dev builds.");

const agent = values.agent ?? process.env.LOOM_AGENT ?? "claude";
if (!agentChoices.includes(agent as AgentChoice)) fail(`Bad --agent: ${agent}`);

const worktreeRoot = values["worktree-root"] ?? process.env.LOOM_WORKTREE_ROOT;

const publicOrigins = [
  ...values["public-origin"],
  ...(process.env.LOOM_PUBLIC_ORIGIN ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
];
for (const origin of publicOrigins) {
  const problem = originProblem(origin);
  if (problem) fail(`Bad --public-origin ${origin}: ${problem}`);
}

const parentPort = (process as { parentPort?: ElectronParentPort }).parentPort;
// `node --watch` also runs its child with IPC (to collect dependencies); that
// parent is no host, so the server prints its sign-in link instead.
const nodeHost = process.send !== undefined && process.env.WATCH_REPORT_DEPENDENCIES === undefined;
const send = parentPort
  ? // Electron's parentPort, not window.postMessage: it has no target origin.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    (message: ServerToHost) => parentPort.postMessage(message)
  : nodeHost
    ? (message: ServerToHost) => process.send?.(message)
    : null;

// Before anything starts a child: on Linux, the PATH the person's shell sets up.
const pathSource = await adoptLoginShellPath();

const dataDir = values["data-dir"] || process.env.LOOM_DATA_DIR || defaultDataDir();
send?.({ type: "language", language: keptLanguage(dataDir) });
// Only Electron has windows to draw in.
const drawing = parentPort && send ? drawnByHost(send) : null;
const server = await startLoomServer({
  ...(drawing ? { drawBlock: drawing.draw } : {}),
  onLanguage: (language) => send?.({ type: "language", language }),
  onRemind: (reminder) => send?.({ type: "remind", ...reminder }),
  port,
  dataDir,
  webRoot: values["web-root"] ?? fileURLToPath(new URL("../../web/dist", import.meta.url)),
  extraOrigins: devOrigins,
  agent: agent as AgentChoice,
  ...(worktreeRoot ? { worktreeRoot } : {}),
  publicOrigins,
  pathSource,
  // With the fake agent it is a test, whose crashes are nobody's.
  ...(agent === "fake"
    ? {}
    : { build: () => buildAt(fileURLToPath(new URL(".", import.meta.url))) }),
  ...(testClock ? { clock: testClock } : {}),
  ...(values.web === undefined ? {} : { web: webFrom(values.web) }),
  // The host starts another one; without a host the person does.
  onLost: (error) => {
    console.error("Loom couldn't start again after going back to a backup:", error);
    process.exit(1);
  },
}).catch((error: unknown) => {
  if (!(error instanceof DataDirInUseError || error instanceof UpdateStoppedError)) throw error;
  // Final: the host must not restart a server that can't have its folder, or
  // that can't back it up before changing it.
  send?.({ type: "refused", reason: inKeptLanguage(dataDir, error.say) });
  console.error(error.message);
  process.exit(3);
});

const onHostMessage = (data: unknown) => {
  const message = hostToServer.safeParse(data);
  if (!message.success || !send) return;
  if (message.data.type === "login-code") {
    const code = server.credentials.issueLoginCode();
    send({ type: "login-code", requestId: message.data.requestId, code });
  } else if (message.data.type === "busy") {
    send({ type: "busy", requestId: message.data.requestId, reason: server.busy() });
  } else if (message.data.type === "github-token") {
    const { requestId } = message.data;
    void githubToken().then((token) => send({ type: "github-token", requestId, token }));
  } else if (message.data.type === "reminder-seen") {
    server.reminderSeen(message.data.id);
  } else if (message.data.type === "clock" && testClock) {
    const { requestId, at } = message.data;
    void testClock.set(at).then(() => send({ type: "clock", requestId }));
  } else if (message.data.type === "drawn-block") {
    drawing?.answered(message.data);
  }
};

if (send) {
  parentPort?.on("message", (event) => onHostMessage(event.data));
  process.on("message", onHostMessage);
  // A Node parent that goes away takes the server with it.
  process.on("disconnect", () => void shutdown());
  send({ type: "ready", port: server.port, secret: server.credentials.secret });
} else {
  const { code } = server.credentials.issueLinkCode();
  console.log(`Loom server listening on http://127.0.0.1:${server.port}`);
  for (const origin of server.publicOrigins) console.log(`Reachable at ${origin}`);
  console.log(`Sign in within 10 minutes: ${server.linkOrigin()}/login#${code}`);
}

// Ctrl+C in a terminal warns first when stopping would cut work off
// (interrupt.ts). A host stops the server its own way; SIGTERM (docker stop,
// a service manager) always stops it.
const interrupts = new InterruptPolicy();
process.on("SIGINT", () => {
  const decision = interrupts.decide(send ? null : server.busy());
  if (decision.stop) void shutdown();
  else console.log(decision.warning);
});
process.on("SIGTERM", () => void shutdown());

async function shutdown(): Promise<never> {
  await server.close();
  process.exit(0);
}

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}
