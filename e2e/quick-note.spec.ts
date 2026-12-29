// A quick note from Home and from Search: the first one asks where the daily notes are
// kept, and each goes to the end of today's, also while that is open.

import { expect, newProject, sidebar, test } from "./fixtures.ts";

test("quick notes go into today's note, and one that isn't saved outlives a reload", async ({
  window,
}) => {
  const dialog = await newProject(window);
  await dialog.getByRole("textbox", { name: "What is the Project called?" }).fill("Garden");
  await dialog.getByRole("button", { name: "Create Project" }).click();
  const nav = await sidebar(window);
  await nav.getByRole("link", { name: "Home" }).click();

  await window.getByRole("banner").getByRole("button", { name: "Quick note" }).click();
  const box = window.getByRole("dialog", { name: "Quick note" });
  await expect(box.getByRole("textbox", { name: "Note" })).toBeFocused();
  await window.keyboard.type("Ask the landlord about the shed");
  await window.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await window.reload();
  await window.getByRole("banner").getByRole("button", { name: "Quick note" }).click();
  await expect(box.getByRole("textbox")).toHaveValue("Ask the landlord about the shed");
  await box.getByRole("button", { name: "Save" }).click();
  await box
    .getByRole("region", { name: "Which Project keeps your daily notes?" })
    .getByRole("button", { name: "Garden" })
    .click();
  await expect(box.getByRole("status")).toContainText("Saved to today");
  await expect(box.getByRole("textbox")).toHaveValue("");
  await box.getByRole("button", { name: "Open" }).click();

  const text = window.getByRole("main").getByRole("textbox", { name: "Text" });
  await expect(text).toHaveText(/^\d\d:\d\d Ask the landlord about the shed$/);

  // The second shows in the note that is open.
  await window.keyboard.press("ControlOrMeta+K");
  await window.keyboard.type("quick note");
  await window.getByRole("option", { name: /^Quick note/ }).click();
  await expect(box.getByRole("textbox")).toBeFocused();
  await window.keyboard.type("Buy seeds");
  await window.keyboard.press("ControlOrMeta+Enter");
  await expect(box.getByRole("status")).toContainText("Saved to today");
  await window.keyboard.press("Escape");
  await expect(text).toHaveText(/shed\d\d:\d\d Buy seeds$/);
});
