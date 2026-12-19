// `pnpm dev` and `pnpm dev:web`: start the dev processes together, prefix
// their output, and stop all of them when one exits or on Ctrl+C.
//
//   node tools/scripts/dev.mjs web       server (from source) + Vite; sign in
//                                        with the link the server prints
//   node tools/scripts/dev.mjs desktop   server dev build (watch) + Vite +
//                                        Electron, which starts the server
//                                        once the watch has written its build.
//                                        Further arguments go to electron-vite,
//                                        e.g. `pnpm dev --remoteDebuggingPort 9222`.

import { spawn, spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const repoRoot = join(import.meta.dirname, "..", "..");
const devOrigin = "http://localhost:5173";
const serverPort = "7420";

/**
 * `after` holds a process back until the one it names prints a line matching
 * that one's `readyLine`.
 * @typedef {{ name: string, command: string, readyLine?: RegExp, after?: string }} DevProcess
 */

/** @type {Record<string, DevProcess[]>} */
const sets = {
  web: [
    {
      name: "server",
      // The data folder `pnpm dev` uses too (apps/desktop, main/index.ts).
      command: `node --watch apps/server/src/main.ts --port ${serverPort} --dev-origin ${devOrigin} --data-dir "${devDataDir()}"`,
    },
    { name: "web", command: "pnpm --filter @loom/web dev" },
  ],
  desktop: [
    // Electron loads dist/main.mjs as it starts. The watch's first build
    // empties dist and rewrites it, so Electron waits for that build to end:
    // started alongside it, the server finds no file, or a half-written one
    // and hangs. A dev build, not a production one, which refuses --dev-origin.
    { name: "server", command: "pnpm --filter @loom/server dev", readyLine: /\bbuilt in\b/ },
    { name: "web", command: "pnpm --filter @loom/web dev" },
    {
      name: "desktop",
      after: "server",
      command: ["pnpm --filter @loom/desktop dev", ...process.argv.slice(3)].join(" "),
    },
  ],
};

/** Electron's appData folder, plus "Loom Dev". */
function devDataDir() {
  const home = homedir();
  const appData =
    process.platform === "win32"
      ? (process.env.APPDATA ?? join(home, "AppData", "Roaming"))
      : process.platform === "darwin"
        ? join(home, "Library", "Application Support")
        : (process.env.XDG_CONFIG_HOME ?? join(home, ".config"));
  return join(appData, "Loom Dev");
}

const which = process.argv[2] ?? "web";
// Defined from here on, also inside `start`, which TypeScript reads before this line.
const set = sets[which] ?? unknownSet();

/** @returns {never} */
function unknownSet() {
  console.error(`Unknown dev set "${which}". Known: ${Object.keys(sets).join(", ")}.`);
  process.exit(1);
}

const env = { ...process.env, LOOM_SERVER_PORT: serverPort, LOOM_DEV_ORIGIN: devOrigin };
/** @type {import("node:child_process").ChildProcess[]} */
const children = [];
let stopping = false;

/** @param {DevProcess} devProcess */
function start({ name, command, readyLine }) {
  if (stopping) return;
  const child = spawn(command, {
    cwd: repoRoot,
    env,
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let ready = false;
  const prefix = `[${name}] `;
  for (const stream of [child.stdout, child.stderr]) {
    let pending = "";
    stream.on("data", (chunk) => {
      const lines = (pending + String(chunk)).split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) {
        process.stdout.write(prefix + line + "\n");
        if (ready || !readyLine?.test(stripVTControlCharacters(line))) continue;
        ready = true;
        for (const next of set) if (next.after === name) start(next);
      }
    });
  }
  child.on("exit", (code) => {
    console.log(`${prefix}exited with ${code}`);
    stopAll(code ?? 1);
  });
}

/** @param {number} code */
function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null || child.pid === undefined) continue;
    // A shell child's own children survive child.kill() on Windows.
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else child.kill("SIGTERM");
  }
  process.exit(code);
}

process.on("SIGINT", () => stopAll(0));
process.on("SIGTERM", () => stopAll(0));

for (const devProcess of set) if (!devProcess.after) start(devProcess);
