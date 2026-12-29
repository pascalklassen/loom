import { fireEvent } from "storybook/test";

/** Esc as a browser sends it: by its `keyCode` an editor knows it, which `userEvent` leaves out. */
export const pressEsc = () =>
  fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape", keyCode: 27 });
