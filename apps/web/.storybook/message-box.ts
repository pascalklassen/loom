/** Pastes into a message box, as a browser does with these on the clipboard. */
export function pasteInto(message: HTMLElement, files: readonly File[], words = ""): void {
  const clipboardData = new DataTransfer();
  for (const file of files) clipboardData.items.add(file);
  if (words) clipboardData.setData("text/plain", words);
  message.focus();
  message.dispatchEvent(
    new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
  );
}

/**
 * What is written in a chat's message box, line by line: it is an editor, with no
 * `value`. A Page mentioned in it reads as its icon and its name.
 */
export const writtenIn = (messageBox: HTMLElement): string =>
  [...messageBox.querySelectorAll("p")].map((line) => line.textContent).join("\n");
