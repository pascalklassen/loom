// `pnpm install` (the `prepare` script): points git at tools/git-hooks, whose
// pre-push runs the quick part of `pnpm check:changed`. Skipped in CI and
// outside a git checkout, such as the Docker build.

import { spawnSync } from "node:child_process";

const inCheckout =
  spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { encoding: "utf8" }).stdout?.trim() ===
  "true";

if (!process.env.CI && inCheckout) {
  spawnSync("git", ["config", "core.hooksPath", "tools/git-hooks"], { stdio: "inherit" });
}
