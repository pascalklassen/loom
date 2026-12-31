// The code of a Custom block. Its Page's text holds it, so that it is written, searched, kept
// in Versions and taken back like any other text.

import type { Node } from "@tiptap/pm/model";

/**
 * The code a Custom block runs: the first block of code in HTML. What else the text says is
 * a note on it. Null while there is none.
 */
export function blockCode(doc: Node): string | null {
  const code = doc.children.find(
    ({ type, attrs }) => type.name === "codeBlock" && attrs["language"] === "html",
  );
  return code && code.textContent.trim() !== "" ? code.textContent : null;
}
