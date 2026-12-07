// Builds native/loom-job, the launcher that puts every child Loom starts in a
// kill-on-close Job Object (docs/decisions/agent-processes.md). The server's
// Vite build copies it next to the bundle; the server's tests use it where
// cargo leaves it. Cargo rebuilds only what changed, so a second call is quick.
// Windows only: elsewhere there is nothing to build.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const crateDir = fileURLToPath(new URL("../../native/loom-job/", import.meta.url));

/** Where `buildLoomJob` leaves the launcher. */
export const loomJobExe = fileURLToPath(
  new URL("../../native/loom-job/target/release/loom-job.exe", import.meta.url),
);

/**
 * Builds the launcher on Windows and returns its path; returns null elsewhere.
 * Throws when cargo is missing or the build fails.
 *
 * @returns {string | null}
 */
export function buildLoomJob() {
  if (process.platform !== "win32") return null;
  const result = spawnSync("cargo", ["build", "--release", "--locked", "--quiet"], {
    cwd: crateDir,
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) {
    throw new Error("Building native/loom-job needs Rust's cargo on PATH (https://rustup.rs).", {
      cause: result.error,
    });
  }
  if (result.status !== 0)
    throw new Error(`cargo build of native/loom-job exited ${result.status}`);
  return loomJobExe;
}

/** Vitest global setup for the server's tests, which start children through it. */
export function setup() {
  buildLoomJob();
}
