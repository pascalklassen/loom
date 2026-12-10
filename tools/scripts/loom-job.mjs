// Builds native/loom-job, the launcher every child Loom starts runs under
// (docs/decisions/agent-processes.md). The server's Vite build copies it next
// to the bundle; the server's tests use it where cargo leaves it. Cargo
// rebuilds only what changed, so a second call is quick. Windows and Linux
// only: elsewhere there is nothing to build.
//
// LOOM_JOB_PREBUILT names a launcher built elsewhere (the Docker image's Rust
// stage), which is used as it is, without cargo.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const crateDir = fileURLToPath(new URL("../../native/loom-job/", import.meta.url));

/** The launcher's file name on this platform. */
export const loomJobName = process.platform === "win32" ? "loom-job.exe" : "loom-job";

/** Where `buildLoomJob` leaves the launcher. */
export const loomJobBinary = fileURLToPath(
  new URL(`../../native/loom-job/target/release/${loomJobName}`, import.meta.url),
);

/**
 * Builds the launcher on Windows and Linux and returns its path; returns null
 * elsewhere. Throws when cargo is missing or the build fails.
 *
 * @returns {string | null}
 */
export function buildLoomJob() {
  if (process.env.LOOM_JOB_PREBUILT) {
    if (!existsSync(process.env.LOOM_JOB_PREBUILT)) {
      throw new Error(
        `LOOM_JOB_PREBUILT names ${process.env.LOOM_JOB_PREBUILT}, which isn't there.`,
      );
    }
    return process.env.LOOM_JOB_PREBUILT;
  }
  if (process.platform !== "win32" && process.platform !== "linux") return null;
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
  return loomJobBinary;
}

/** Vitest global setup for the server's tests, which start children through it. */
export function setup() {
  buildLoomJob();
}
