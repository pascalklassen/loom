// The public origin set in Settings applies at the next start, where sign-in
// links point at it and the Doctor checks it.

import type { Page } from "@playwright/test";
import { desktopWindow, expect, launchApp, openSettings, test } from "./fixtures.ts";

const origin = "https://desk.example-tailnet.ts.net";

/** Opens Settings, and Doctor from there. */
async function open(page: Page, place: "Settings" | "Doctor") {
  await openSettings(page);
  if (place === "Doctor") await page.getByRole("link", { name: "Open Doctor" }).click();
}

test("a public origin saved in Settings is used after a restart", async ({ userData }) => {
  const first = await launchApp(userData);
  const window = await desktopWindow(first);
  await open(window, "Settings");
  const field = window.getByRole("textbox", { name: "Remote access" });

  await field.fill("http://desk.example-tailnet.ts.net");
  await window
    .getByRole("region", { name: "Remote access" })
    .getByRole("button", { name: "Save" })
    .click();
  await expect(window.getByText("A public origin must start with https://.")).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");

  // Typed with a capital and a trailing slash; saved as the origin.
  await field.fill("https://Desk.example-tailnet.ts.net/");
  await window
    .getByRole("region", { name: "Remote access" })
    .getByRole("button", { name: "Save" })
    .click();
  await expect(field).toHaveValue(origin);

  // Not in force until the next start.
  await window.getByRole("button", { name: "Open on another device" }).click();
  await expect(window.getByRole("dialog").getByText(/\/login#/)).toHaveText(
    /^http:\/\/127\.0\.0\.1:/,
  );
  await first.close();

  const second = await launchApp(userData);
  try {
    const again = await desktopWindow(second);
    await open(again, "Settings");
    await again.getByRole("button", { name: "Open on another device" }).click();
    await expect(again.getByRole("dialog").getByText(/\/login#/)).toHaveText(
      new RegExp(`^${origin}/login#[\\w-]{22}$`),
    );
    await again.keyboard.press("Escape");

    await open(again, "Doctor");
    const check = again.locator('[data-check="remote-access"]');
    await expect(check).toContainText("Remote access", { timeout: 30_000 });
    // This machine's Tailscale decides pass or fail; either way the check
    // runs against the origin in force.
    await expect(check).not.toHaveAttribute("data-status", "skip");
  } finally {
    await second.close();
  }
});
