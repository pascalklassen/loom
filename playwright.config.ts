// End-to-end journeys against the built Electron app. `pnpm e2e` builds
// first; see e2e/.

import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  forbidOnly: !!process.env.CI,
  // Once more in CI, where a busy runner can be slow; a test that passes only
  // then is reported as flaky, to be fixed rather than retried for good.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { trace: "retain-on-failure" },
});
