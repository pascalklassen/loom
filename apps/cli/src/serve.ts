// `loom serve`: the Loom server with no window (docs/decisions/one-wire.md,
// plan step 6.4). It runs the same server entry the desktop runs, as a child
// with this terminal, on port 7430 unless `--port` says otherwise. Without a
// host the server prints its own sign-in link, and on Ctrl+C it warns first
// when stopping would cut work off.

import { spawn } from "node:child_process";
import type { Layout } from "./layout.ts";

/** The `loom serve` port (docs/decisions/loopback-security.md, "Ports"). */
export const servePort = 7430;

/** Ctrl+C is the server's to handle; this process only waits for it. */
const ignore = () => {};

/** Runs the server until it exits; resolves with its exit code. */
export function serve(args: readonly string[], layout: Layout): Promise<number> {
  // The server parses its own flags, and a later flag wins, so the person's
  // `--port` or `--web-root` replaces these defaults.
  const child = spawn(
    process.execPath,
    [layout.serverEntry, "--port", String(servePort), "--web-root", layout.webRoot, ...args],
    // ELECTRON_RUN_AS_NODE, when set, passes on with the environment.
    { stdio: "inherit" },
  );
  // Ctrl+C reaches the server too, which decides whether to stop. SIGTERM
  // (docker stop) comes to this process only, so it is passed on.
  const forward = () => child.kill("SIGTERM");
  process.on("SIGINT", ignore);
  process.on("SIGTERM", forward);
  return new Promise((resolve) => {
    child.once("error", (error) => {
      console.error(`Couldn't start the Loom server: ${error.message}`);
      resolve(1);
    });
    child.once("exit", (code, signal) => {
      process.off("SIGINT", ignore);
      process.off("SIGTERM", forward);
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}
