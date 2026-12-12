// Compares each story, after its play function, with its reference image in
// .storybook/screenshots/<theme>/<story id>.png. Loaded only by
// `pnpm screenshots` (LOOM_SCREENSHOTS=1, see vitest.config.ts), which runs in
// the Linux container the references were taken in.

import { afterEach, expect } from "vitest";
import { page } from "vitest/browser";

/** Set by the Vitest project: the theme this run renders stories in. */
declare const LOOM_STORY_THEME: "light" | "dark";

afterEach(async (context) => {
  const { task } = context;
  const { storyId } = task.meta as { storyId?: string };
  // A story that already failed has nothing worth comparing.
  if (storyId === undefined || (task.result?.errors?.length ?? 0) > 0) return;
  // Design variants are throwaway (the design-variants skill): no references.
  const { story } = context as { story?: { tags?: string[] } };
  if (story?.tags?.includes("prototype")) return;

  await document.fonts.ready;
  // What loads after first paint marks itself busy until it is ready. A story
  // that stays busy (its data never arrives) is shot as it is, as
  // `pnpm stories:shot` does.
  const deadline = performance.now() + 5_000;
  while (document.querySelector('[aria-busy="true"]') && performance.now() < deadline) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  await quietDom(deadline);

  // Stories render into <body>, and dialogs portal there too. (The linter
  // can't see that a setup file's afterEach runs inside each test.)
  // oxlint-disable-next-line vitest/no-standalone-expect
  await expect
    .element(page.elementLocator(document.body))
    .toMatchScreenshot(`${LOOM_STORY_THEME}/${storyId}`, {
      screenshotOptions: { style: steadyMonaco },
    });
});

/**
 * Resolves once nothing has been added, removed or retyped in the page for
 * 300 ms, or at the deadline: some content lands after a component stops being
 * busy, such as Monaco's lines once it has tokenized them. Attribute changes
 * don't count, so a blinking cursor can't hold it open.
 */
function quietDom(deadline: number): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const done = () => {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(cap);
      resolve();
    };
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(done, 300);
    };
    const observer = new MutationObserver(restart);
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    const cap = setTimeout(done, Math.max(0, deadline - performance.now()));
    restart();
  });
}

/**
 * Applied to the shot only, for what Monaco draws by chance:
 * - a scrollbar's thumb, shown after layout and faded out on a timer;
 * - the overview ruler beside the scrollbar, a canvas painted a frame after
 *   layout (its border and the cursor's mark), which a shot may come before;
 * - the text cursor, which blinks;
 * - the syntax colours of a one-column diff's deleted lines, which it paints
 *   only if the original side finished tokenizing first, and with Shiki's
 *   tokenizer it sometimes never repaints them. The lines, their backgrounds
 *   and change marks are still compared; their token colours aren't.
 */
const steadyMonaco = `
  .monaco-scrollable-element > .scrollbar > .slider { visibility: hidden !important; }
  .monaco-editor canvas.decorationsOverviewRuler { visibility: hidden !important; }
  .monaco-editor .cursors-layer > .cursor { visibility: hidden !important; }
  .view-lines.line-delete span { color: inherit !important; font-style: normal !important; }
`;
