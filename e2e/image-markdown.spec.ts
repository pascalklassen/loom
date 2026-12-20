// Image and markdown tabs: an image of the checkout loads from the server's own
// image route under the CSP, with no `data:` or `blob:`, and markdown opens
// rendered, with its source a toggle away.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { addProject, expect, leftRail, selectProject, test } from "./fixtures.ts";

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#5b63b7"/></svg>\n';

test("an image and a markdown file open in their tabs under the CSP", async ({ window, repo }) => {
  const path = await repo("pictured");
  writeFileSync(join(path, "logo.svg"), svg);
  writeFileSync(join(path, "README.md"), "# Pictured\n\n![The logo](logo.svg)\n");
  await window.evaluate(`
    globalThis.cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) =>
      globalThis.cspViolations.push(event.violatedDirective + " " + event.blockedURI));
  `);
  await addProject(window, path);
  await selectProject(window, "pictured");

  await leftRail(window).getByRole("button", { name: "Files", exact: true }).click();
  await window.getByRole("treeitem", { name: "logo.svg", exact: true }).click();
  const view = window.getByRole("group", { name: "logo.svg" });
  await expect(view).toHaveAttribute("aria-busy", "false");
  await expect(view.getByRole("img", { name: "logo.svg" })).toBeVisible();
  await expect(window.getByText("40 × 20")).toBeVisible();
  await expect(window.getByText("logo.svg couldn't be shown.")).toBeHidden();

  await window.getByRole("treeitem", { name: "README.md", exact: true }).click();
  const document = window.getByRole("document", { name: "README.md" });
  await expect(document.getByRole("heading", { level: 1, name: "Pictured" })).toBeVisible();
  await expect(document.getByRole("img", { name: "The logo" })).toBeVisible();
  await window.getByRole("button", { name: "Source" }).click();
  await expect(window.locator('[data-code-surface="file-view"]')).toBeVisible();

  expect(await window.evaluate("globalThis.cspViolations")).toEqual([]);
});
