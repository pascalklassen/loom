// A Page on paper, in the desktop app: as a PDF, which is read here, and through the
// system's print dialog, which a test can't press and is caught instead.

import { join } from "node:path";
import type { Page } from "@playwright/test";
import { readPdf } from "../apps/server/src/testing/read-pdf.ts";
import {
  addPlainProject,
  appearance,
  expect,
  openSettings,
  pickInRow,
  test,
  topBar,
} from "./fixtures.ts";

const fromMenu = async (page: Page, title: string, item: string) => {
  await topBar(page)
    .getByRole("button", { name: `More for ${title}` })
    .click();
  await page.getByRole("menuitem", { name: item }).click();
};

test("a Page is saved as a PDF and printed, all of it and on white", async ({
  app,
  window,
  userData,
}) => {
  await addPlainProject(window, "Garden");
  await openSettings(window);
  await appearance(window, "Dark").click();
  await pickInRow(window, "Garden", "New Page");
  await expect(window.getByRole("textbox", { name: "Page title" })).toBeFocused();
  const lines = Array.from({ length: 60 }, (_, index) => `Bed ${index + 1} has beans.`);
  await window.keyboard.type("Beds: what grows where?\n");
  await window.keyboard.insertText(lines[0]!);
  for (const line of lines.slice(1)) {
    await window.keyboard.press("Enter");
    await window.keyboard.insertText(line);
  }

  // The look that goes on paper, and what the person picks in the system's dialogs.
  await window.evaluate(`addEventListener("beforeprint", () => {
    globalThis.printedIn = document.documentElement.className;
  })`);
  const file = join(userData, "beds.pdf");
  await app.evaluate(({ BrowserWindow, dialog }, path) => {
    const asked = { name: "", printed: 0 };
    Object.assign(globalThis, { asked });
    dialog.showSaveDialog = (async (_window: unknown, { defaultPath }: { defaultPath: string }) => {
      asked.name = defaultPath;
      return { canceled: false, filePath: path };
    }) as unknown as typeof dialog.showSaveDialog;
    for (const { webContents } of BrowserWindow.getAllWindows()) {
      webContents.print = (_options, done) => {
        asked.printed += 1;
        done?.(false, "Print job canceled");
      };
    }
  }, file);
  const asked = () =>
    app.evaluate(
      () => (globalThis as unknown as { asked: { name: string; printed: number } }).asked,
    );

  await fromMenu(window, "Beds: what grows where?", "Save as PDF…");
  await expect(window.getByText("Saved as PDF")).toBeVisible();
  expect((await asked()).name).toMatch(/Beds- what grows where-\.pdf$/);
  const { sheets, title } = await readPdf(file);
  expect(title).toBe("Beds: what grows where?");
  // No bar, no sidebar, and nothing left out where a sheet ends.
  expect(sheets.length).toBeGreaterThan(1);
  expect(sheets.join(" ")).toBe(`Beds: what grows where? ${lines.join(" ")}`);
  expect(await window.evaluate("globalThis.printedIn")).toMatch(/\blight\b/);
  await expect(window.locator("html")).toHaveClass(/dark/);

  // Cancelled there, which is no failure.
  await window.keyboard.press("ControlOrMeta+p");
  await expect.poll(async () => (await asked()).printed).toBe(1);
  await expect(window.locator("[data-print-sheet]")).toHaveCount(0);
  await expect(window.getByText("Couldn't print the Page")).toHaveCount(0);
});
