import { expect, fireEvent, waitFor } from "storybook/test";
import { appAt, seeded } from "../../.storybook/app-at.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { textOf, writingOn } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { monacoReady } from "../code/monaco.ts";
import { seedCheckoutFiles } from "../files/file-samples.ts";
import { docOf, line, samplePage } from "../pages/page-samples.ts";
import { layoutQueryKey } from "../workbench/layout-query.ts";
import { sampleWorkspace, seedSampleWorkspace } from "../workspaces/workspace-samples.ts";

// Option types on a Mac: "é", "©" and "å" are written with it. Where text is typed
// these keys write, and elsewhere they are the shortcuts they are on every platform.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
  beforeEach: () => {
    Object.defineProperty(navigator, "userAgentData", {
      configurable: true,
      value: { platform: "macOS" },
    });
    return () => void delete (navigator as { userAgentData?: unknown }).userAgentData;
  },
});

/** Option and a key as a Mac sends them. True where the key is left to write. */
const option = (target: Element, code: string, key: string) =>
  fireEvent.keyDown(target, { code, key, altKey: true });

const page = samplePage("9c000000-0000-4000-8000-000000000001", "Café", 5);

/** "é" and "å" in a Page stay in it. Beside its text the same keys show the files. */
export const InAPage = meta.story({
  ...writingOn(page, docOf(line("Tea and cake."))),
  play: async ({ canvas }) => {
    const text = await textOf(canvas);
    text.focus();
    await expect(option(text, "KeyE", "Dead")).toBe(true);
    await expect(option(text, "KeyA", "å")).toBe(true);
    await expect(text).toBeVisible();
    text.blur();
    await expect(option(document.body, "KeyE", "Dead")).toBe(false);
    await expect(await canvas.findByRole("region", { name: "Right sidebar" })).toBeVisible();
  },
});

const checkout = { workspaceId: sampleWorkspace.id };

/** "å" in the code editor is written; it doesn't lead to the chat. */
export const InCode = meta.story({
  ...appAt(`/projects/loom/workspaces/${sampleWorkspace.id}/code?tab=file:src/app.ts`),
  loaders: [async () => void (await monacoReady())],
  beforeEach: seeded((queryClient) => {
    const undo = seedSampleWorkspace(queryClient);
    queryClient.setQueryData(layoutQueryKey(checkout), null);
    seedCheckoutFiles(queryClient, checkout);
    return undo;
  }),
  play: async ({ canvas, canvasElement }) => {
    const editor = await waitFor(() => {
      const found = canvasElement.querySelector<HTMLElement>(".native-edit-context");
      expect(found).not.toBeNull();
      return found!;
    });
    editor.focus();
    await expect(option(editor, "KeyA", "å")).toBe(true);
    await expect(canvas.getByRole("region", { name: "Code" })).toBeVisible();
  },
});
