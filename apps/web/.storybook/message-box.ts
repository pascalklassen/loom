/**
 * What is written in a chat's message box, line by line: it is an editor, with no
 * `value`. A Page mentioned in it reads as its icon and its name.
 */
export const writtenIn = (messageBox: HTMLElement): string =>
  [...messageBox.querySelectorAll("p")].map((line) => line.textContent).join("\n");
