// The file row the keyboard is on in the Files panel's tree, for the actions
// that do by key what dragging a tree file does (docs/STYLEGUIDE.md,
// Dragging): open it to the side, or add it to the agent's context. The tree
// draws its rows in a shadow root, so the page's focus is its host element.

/** The checkout path of the focused file row, or null when focus is elsewhere. */
export function focusedTreeFile(document: Document = globalThis.document): string | null {
  const host = document.activeElement;
  if (!host || host.localName !== "file-tree-container") return null;
  const row = host.shadowRoot?.activeElement?.closest('[data-type="item"][data-item-type="file"]');
  return row?.getAttribute("data-item-path") ?? null;
}
