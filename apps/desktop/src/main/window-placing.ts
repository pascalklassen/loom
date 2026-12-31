// Where another window of Loom opens. Pure, so it is testable without Electron.

import type { Rectangle } from "electron";

/** So much further down and to the right that the title bar of the one behind stays in sight. */
const step = 32;

/**
 * As large as the window it comes from, and a step beside it. An edge that would leave the
 * screen starts again at the screen's own.
 */
export function besideWindow(from: Rectangle, workArea: Rectangle): Rectangle {
  const width = Math.min(from.width, workArea.width);
  const height = Math.min(from.height, workArea.height);
  const x = from.x + step;
  const y = from.y + step;
  return {
    x: x + width > workArea.x + workArea.width ? workArea.x : x,
    y: y + height > workArea.y + workArea.height ? workArea.y : y,
    width,
    height,
  };
}
