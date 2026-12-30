// Whether the person moves with the keyboard, which is when focus rings show
// (`focus-visible:` and `keys:` in styles/globals.css). The browser's own
// `:focus-visible` shows them to a mouse too: at any key pressed after a click, and
// on what gets the focus back when a chat, a menu or a dialog closes.

const mark = "data-keyboard";

/** The keys that go from one thing to the next. In a text they move the caret. */
const moves = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

const isWrittenIn = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches("input, textarea, [role=textbox]"));

function movesTheFocus(event: KeyboardEvent): boolean {
  if (event.key === "Tab") return true;
  // Loom's own shortcuts between its parts. AltGr writes: "@" on a German keyboard.
  if (event.altKey && event.key !== "Alt" && !event.getModifierState("AltGraph")) return true;
  return moves.has(event.key) && !isWrittenIn(event.composedPath()[0] ?? null);
}

/** Marks the page while the person moves with the keyboard, until the next press of a pointer. */
export function followKeyboard(): void {
  const page = document.documentElement;
  // Before anything that stops the event, or moves the focus at it.
  addEventListener(
    "keydown",
    (event) => {
      if (movesTheFocus(event)) page.setAttribute(mark, "");
    },
    { capture: true },
  );
  addEventListener("pointerdown", () => page.removeAttribute(mark), { capture: true });
}
