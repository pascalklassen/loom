// Where the `loom-job` launcher is (native/loom-job): next to the server bundle
// when built, where cargo leaves it in a source checkout.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function loomJobPath(): string {
  const name = process.platform === "win32" ? "loom-job.exe" : "loom-job";
  const candidates = [
    new URL(`./${name}`, import.meta.url),
    new URL(`../../../../native/loom-job/target/release/${name}`, import.meta.url),
  ].map((url) => fileURLToPath(url));
  const found = candidates.find((path) => existsSync(path));
  if (!found) {
    throw new Error(
      `${name} is missing (looked in ${candidates.join(", ")}). ` +
        "Build it with `cargo build --release` in native/loom-job.",
    );
  }
  return found;
}
