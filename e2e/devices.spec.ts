// Plan step 6.2: a sign-in link from the desktop signs another browser in as
// a Device, which shows in Settings, can be renamed, and is shut out at once
// when revoked.

import { chromium, type Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const phoneAgent =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";

async function openSettings(page: Page) {
  await page
    .getByRole("navigation", { name: "Places" })
    .getByRole("link", { name: "Settings" })
    .click();
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Settings");
}

const devices = (page: Page) => page.getByRole("list", { name: "Devices" });

test("a sign-in link adds a Device that can be renamed and revoked", async ({ window }) => {
  await openSettings(window);
  await window.getByRole("button", { name: "Open on another device" }).click();
  const dialog = window.getByRole("dialog", { name: "Open on another device" });
  await expect(dialog.getByRole("img", { name: "Sign-in link for another device" })).toBeVisible();
  const url = (await dialog.getByText(/\/login#/).textContent()) ?? "";
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/login#[\w-]{22}$/);
  await dialog.getByRole("button", { name: "Close" }).click();

  const browser = await chromium.launch();
  try {
    const phone = await (await browser.newContext({ userAgent: phoneAgent })).newPage();
    await phone.goto(url);
    await phone.waitForURL((u) => u.pathname === "/projects");

    await openSettings(phone);
    await expect(devices(phone).getByRole("listitem")).toContainText("Chrome on Android");
    await expect(devices(phone).getByRole("listitem")).toContainText("This browser");

    const row = devices(window).getByRole("listitem").filter({ hasText: "Chrome on Android" });
    await row.getByRole("button", { name: "Rename Chrome on Android" }).click();
    // While renaming, the name is the field's value, not the row's text.
    await devices(window).getByRole("textbox", { name: "Device name" }).fill("Pixel");
    await devices(window).getByRole("button", { name: "Save" }).click();
    await expect(devices(phone).getByRole("listitem")).toContainText("Pixel");

    const renamed = devices(window).getByRole("listitem").filter({ hasText: "Pixel" });
    await renamed.getByRole("button", { name: "Revoke" }).click();
    await window
      .getByRole("dialog", { name: "Revoke Pixel?" })
      .getByRole("button", { name: "Revoke" })
      .click();
    await expect(devices(window)).toHaveCount(0);

    await phone.reload();
    await expect(phone.getByText("Not signed in")).toBeVisible();
  } finally {
    await browser.close();
  }
});

test("a used link can't sign in a second browser", async ({ window }) => {
  await openSettings(window);
  await window.getByRole("button", { name: "Open on another device" }).click();
  const url =
    (await window
      .getByRole("dialog")
      .getByText(/\/login#/)
      .textContent()) ?? "";

  const browser = await chromium.launch();
  try {
    const first = await (await browser.newContext()).newPage();
    await first.goto(url);
    await first.waitForURL((u) => u.pathname === "/projects");

    const second = await (await browser.newContext()).newPage();
    await second.goto(url);
    await expect(second.getByText(/already used or has expired/)).toBeVisible();
  } finally {
    await browser.close();
  }
});
