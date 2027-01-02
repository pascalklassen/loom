// What the stories about links in a Page share: the caret, the list that "@" opens, and
// the clipboard.

import { expect, fn, screen, waitFor, within } from "storybook/test";
import { textOf, type Canvas } from "./page-story.ts";

/** Selects these words, wherever they are in the text. */
export async function select(canvas: Canvas, words: string): Promise<void> {
  const text = await textOf(canvas);
  await waitFor(() => expect(text.textContent).toContain(words));
  const letters = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  while (letters.nextNode()) {
    const node = letters.currentNode as Text;
    const at = node.data.indexOf(words);
    if (at === -1) continue;
    text.focus();
    document.getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
    return;
  }
  throw new Error(`“${words}” isn't in one piece`);
}
/** Puts the caret at the end of these words. */
export async function caretAfter(canvas: Canvas, words: string): Promise<void> {
  await select(canvas, words);
  document.getSelection()!.collapseToEnd();
}
export const list = () => screen.findByRole("listbox", { name: "Link to" });
export const listIsGone = () => waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
export const offered = async () =>
  within(await list())
    .getAllByRole("option")
    .map((option) => option.innerText.replaceAll(/\s+/g, " ").trim());

export async function paste(canvas: Canvas, data: Record<string, string>): Promise<void> {
  const clipboardData = new DataTransfer();
  for (const [type, each] of Object.entries(data)) clipboardData.setData(type, each);
  (await textOf(canvas)).dispatchEvent(
    new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
  );
}
export async function copied(canvas: Canvas): Promise<DataTransfer> {
  const clipboardData = new DataTransfer();
  (await textOf(canvas)).dispatchEvent(
    new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true }),
  );
  return clipboardData;
}
/** What Loom writes to the clipboard while the story does this, and the HTML that goes with it. */
export async function wroteAsHtmlToo(
  during: () => Promise<void>,
): Promise<{ text: string; html: string | null }> {
  const write = fn(async (_text: string, _html: string | null = null) => {});
  const inOne = async ([item]: ClipboardItem[]) => {
    const as = async (type: string) => (await item!.getType(type)).text();
    const html = item!.types.includes("text/html") ? await as("text/html") : null;
    await write(await as("text/plain"), html);
    // Not at once, like the browser: Sonner would show "Copying…" after "Link copied".
    await new Promise((done) => setTimeout(done, 20));
  };
  const { clipboard } = navigator;
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: (text: string) => write(text), write: inOne },
  });
  try {
    await during();
    await waitFor(() => expect(write).toHaveBeenCalledOnce());
    const [text, html = null] = write.mock.calls[0]!;
    return { text, html };
  } finally {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
  }
}
export const wroteToClipboard = async (during: () => Promise<void>): Promise<string> =>
  (await wroteAsHtmlToo(during)).text;
