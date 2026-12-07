// Launches the built desktop app with its own profile.

import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, test as base, type ElectronApplication, type Page } from "@playwright/test";

const desktopDir = join(import.meta.dirname, "..", "apps", "desktop");
const electronPath = createRequire(join(desktopDir, "package.json"))("electron") as string;

export const test = base.extend<{ app: ElectronApplication; window: Page }>({
  // Playwright reads a fixture's dependencies from this pattern; none here.
  // oxlint-disable-next-line no-empty-pattern
  app: async ({}, use) => {
    const userData = mkdtempSync(join(tmpdir(), "loom-e2e-"));
    const app = await _electron.launch({
      executablePath: electronPath,
      args: [desktopDir],
      env: { ...productionEnv(), LOOM_USER_DATA_DIR: userData },
    });
    await use(app);
    await app.close();
    rmSync(userData, { recursive: true, force: true });
  },
  window: async ({ app }, use) => {
    await use(await app.firstWindow());
  },
});

export { expect } from "@playwright/test";

/** This environment without the variables `pnpm dev` sets. */
function productionEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "LOOM_DEV_ORIGIN" && key !== "LOOM_SERVER_PORT") {
      env[key] = value;
    }
  }
  return env;
}

/** Opens the ticks diagnostics page, which shows a live stream from the server. */
export async function openTicks(page: Page): Promise<void> {
  // Wait for the first load, whose redirect from / would otherwise win.
  await page.getByTestId("health").waitFor();
  await page.goto(new URL("/ticks?rate=5", page.url()).href);
  await page.getByRole("heading", { name: "Ticks" }).waitFor();
}

/** The tick count on the page, once one is shown. */
export async function tickCount(page: Page): Promise<number> {
  const output = page.getByTestId("tick-count");
  await output.filter({ hasText: /^\d+$/ }).waitFor();
  return Number(await output.textContent());
}

/** The pid of the server's utilityProcess. */
export async function serverPid(app: ElectronApplication): Promise<number> {
  const pid = await app.evaluate(
    ({ app: electronApp }) =>
      electronApp.getAppMetrics().find((metric) => metric.name === "Loom server")?.pid,
  );
  if (pid === undefined) throw new Error("No Loom server process");
  return pid;
}
