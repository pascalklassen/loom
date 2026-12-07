// `pnpm dev` and `pnpm dev:web`: start the dev processes together, prefix
// their output, and stop all of them when one exits or on Ctrl+C.
//
//   node tools/scripts/dev.mjs web       server (from source) + Vite; sign in
//                                        with the link the server prints
//   node tools/scripts/dev.mjs desktop   server dev build (watch) + Vite +
//                                        Electron, which starts the server.
//                                        Further arguments go to electron-vite,
//                                        e.g. `pnpm dev --remoteDebuggingPort 9222`.

import { spawn, spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

const repoRoot = join(import.meta.dirname, "..", "..");
const devOrigin = "http://localhost:5173";
const serverPort = "7420";

/** @type {Record<string, { name: string, command: string, cwd?: string }[]>} */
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
    { name: "server", command: "pnpm --filter @loom/server dev" },
    { name: "web", command: "pnpm --filter @loom/web dev" },
    {
      name: "desktop",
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
const set = sets[which];
if (!set) {
  console.error(`Unknown dev set "${which}". Known: ${Object.keys(sets).join(", ")}.`);
  process.exit(1);
}

if (which === "desktop") {
  // Electron forks the server's built entry. Build it in dev mode before
  // Electron starts; a production build would refuse --dev-origin.
  const result = spawnSync("pnpm --filter @loom/server build:dev", {
    cwd: repoRoot,
    stdio: "inherit",
    shell: true,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const env = { ...process.env, LOOM_SERVER_PORT: serverPort, LOOM_DEV_ORIGIN: devOrigin };
const children = set.map(({ name, command }) => {
  const child = spawn(command, {
    cwd: repoRoot,
    env,
    shell: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const prefix = `[${name}] `;
  for (const stream of [child.stdout, child.stderr]) {
    let pending = "";
    stream.on("data", (chunk) => {
      const lines = (pending + String(chunk)).split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) process.stdout.write(prefix + line + "\n");
    });
  }
  child.on("exit", (code) => {
    console.log(`${prefix}exited with ${code}`);
    stopAll(code ?? 1);
  });
  return child;
});

let stopping = false;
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
