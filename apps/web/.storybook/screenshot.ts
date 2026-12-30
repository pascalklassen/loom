// Compares each story, after its play function, with its reference image in
// .storybook/screenshots/<theme>/<story id>.png. Loaded only by
// `pnpm screenshots` (LOOM_SCREENSHOTS=1, see vitest.config.ts), which runs in
// the Linux container the references were taken in.

import { afterEach, beforeEach, expect } from "vitest";
import { page } from "vitest/browser";
import { settled } from "./settled.ts";

/** Set by the Vitest project: the theme this run renders stories in. */
declare const LOOM_STORY_THEME: "light" | "dark";

/** How often this story had failed before this try: a retry's task still has those errors. */
let failedBefore = 0;

beforeEach(({ task }) => {
  failedBefore = task.result?.errors?.length ?? 0;
});

afterEach(async (context) => {
  const { task } = context;
  const { storyId } = task.meta as { storyId?: string };
  // A story that already failed has nothing worth comparing.
  if (storyId === undefined || (task.result?.errors?.length ?? 0) > failedBefore) return;
  // Design variants are throwaway (the design-variants skill): no references.
  const { story } = context as { story?: { tags?: string[] } };
  if (story?.tags?.includes("prototype")) return;

  // A story that stays busy (its data never arrives) is shot as it is, as
  // `pnpm stories:shot` does.
  await settled();

  // The browser draws only what its window shows, so a longer page gets a window
  // as long as it is. (The next story's window is set before it renders.)
  const { height } = document.body.getBoundingClientRect();
  if (height > window.innerHeight) {
    await page.viewport(window.innerWidth, Math.ceil(height));
    await settled();
  }

  // Stories render into <body>, and dialogs portal there too. (The linter
  // can't see that a setup file's afterEach runs inside each test.)
  // oxlint-disable-next-line vitest/no-standalone-expect
  await expect
    .element(page.elementLocator(document.body))
    .toMatchScreenshot(`${LOOM_STORY_THEME}/${storyId}`, {
      screenshotOptions: { style: steady },
    });
});

/**
 * Applied to the shot only, for what is drawn by chance. By dockview, the tab
 * strip's scrollbar, shown while it scrolls and faded out. By Monaco:
 * - a scrollbar's thumb, shown after layout and faded out on a timer;
 * - the overview ruler beside the scrollbar, a canvas painted a frame after
 *   layout (its border and the cursor's mark), which a shot may come before;
 * - the text cursor, which blinks;
 * - the syntax colours of a one-column diff's deleted lines, which it paints
 *   only if the original side finished tokenizing first, and with Shiki's
 *   tokenizer it sometimes never repaints them. The lines, their backgrounds
 *   and change marks are still compared; their token colours aren't.
 */
const steady = `
  .dv-scrollable > .dv-scrollbar { visibility: hidden !important; }
  .monaco-scrollable-element > .scrollbar > .slider { visibility: hidden !important; }
  .monaco-editor canvas.decorationsOverviewRuler { visibility: hidden !important; }
  .monaco-editor .cursors-layer > .cursor { visibility: hidden !important; }
  .view-lines.line-delete span { color: inherit !important; font-style: normal !important; }
`;
