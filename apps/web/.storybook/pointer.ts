import { expect, waitFor } from "storybook/test";

/** The mouse, as far as a drag hears it. */
export const pointer = (
  type: "pointerdown" | "pointermove" | "pointerup",
  on: Element,
  at: { clientX: number; clientY: number },
) =>
  on.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
      ...at,
    }),
  );

/** Takes something and holds it over another. */
export function drag(what: Element, over: Element, at: { clientX: number; clientY: number }) {
  const { left, top } = what.getBoundingClientRect();
  const start = { clientX: left + 4, clientY: top + 4 };
  pointer("pointerdown", what, start);
  pointer("pointermove", what, { ...start, clientY: start.clientY + 8 });
  pointer("pointermove", over, at);
}

/** For a story that ends in the middle of a drag: what is dragged is faint as long as it is held. */
export const whileHeld = {
  a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } },
};

/** Whether it has gone aside for what is dragged, which leaves a gap. */
export const hasMadeRoom = (what: Element) =>
  waitFor(() => expect(getComputedStyle(what).transform).toMatch(/^matrix/));
