import { waitFor } from "storybook/test";
import type { Canvas } from "./page-story.ts";
import { settled } from "./settled.ts";

/** Folds every stretch of Claude's steps in the chat open, so that each step has its line. */
export async function openSteps(
  canvas: Canvas,
  userEvent: { click: (at: Element) => Promise<void> },
) {
  const transcript = await canvas.findByRole("log");
  // It goes along with its end until a step is folded open, and then stays where it is.
  await settled();
  const folded = await waitFor(() => {
    const found = transcript.querySelectorAll("[data-from]:not(:has([data-row])) button");
    if (found.length === 0) throw new Error("No steps are folded");
    return found;
  });
  for (const line of folded) await userEvent.click(line);
  await settled();
}
