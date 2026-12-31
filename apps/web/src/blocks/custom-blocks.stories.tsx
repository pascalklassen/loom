import { expect, userEvent, waitFor, within } from "storybook/test";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import { type Canvas, writingOn } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { code, docOf, line, samplePage } from "../pages/page-samples.ts";
import { faulty, habits } from "./block-samples.ts";

// A Custom block on its own Page. What it draws is in a frame of its own that nothing here
// can look into: its height says that it drew.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage("9a000000-0000-4000-8000-0000000000b1", "Habits this week", 20, {
  block: true,
});
const withCode = (html: string) =>
  writingOn(page, docOf(line("Made from the notes of last week."), code("html", html)));

const framesIn = (canvas: Canvas) =>
  canvas
    .queryAllByTitle("Habits this week")
    .filter(({ tagName }: HTMLElement) => tagName === "IFRAME");
/** The block's frame, once it drew something. */
const frameIn = async (canvas: Canvas) =>
  waitFor(
    () => {
      const [frame] = framesIn(canvas);
      expect(frame?.clientHeight).toBeGreaterThan(20);
      return frame!;
    },
    { timeout: 5000 },
  );

export const Drawn = meta.story({
  ...withCode(habits),
  play: async ({ canvas }) => {
    await expect(await frameIn(canvas)).toHaveAttribute("sandbox", "allow-scripts");
    await expect(canvas.queryByText("Made from the notes of last week.")).not.toBeVisible();
    await expect(canvas.queryByText(/^Something in this block failed/)).toBeNull();
  },
});

export const OnAPhone = meta.story({
  ...withCode(habits),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => void (await frameIn(canvas)),
});

/** Its Page's menu shows the code in its place, to be read and changed, and the block again. */
export const ShowingItsCode = meta.story({
  ...withCode(habits),
  play: async ({ canvas, canvasElement }) => {
    await frameIn(canvas);
    const choose = async () => {
      await userEvent.click(
        // The one after the row's in the sidebar.
        canvas.getAllByRole("button", { name: "More for Habits this week" }).at(-1)!,
      );
      const menu = within(canvasElement.ownerDocument.body);
      await userEvent.click(await menu.findByRole("menuitem", { name: /^Show the code/ }));
    };
    await choose();
    await expect(await canvas.findByText("Made from the notes of last week.")).toBeVisible();
    await expect(framesIn(canvas)).toHaveLength(0);
    await choose();
    await frameIn(canvas);
    await choose();
  },
});

/** Its code has a fault: Loom says so in the block's words, as text, with a way to have it mended. */
export const WithAFault = meta.story({
  ...withCode(faulty),
  play: async ({ canvas }) => {
    await frameIn(canvas);
    const says = await canvas.findByText(/^Something in this block failed/);
    await expect(says).toHaveTextContent(/: TypeError: .*reading 'map'.*\(line 4\)$/);
    // Beside the one in the top bar.
    await expect(canvas.getAllByRole("button", { name: "Ask Claude" }).at(-1)!).toBeVisible();
  },
});

export const WithAFaultInGerman = meta.story({
  ...withCode(faulty),
  globals: { language: "de-DE", viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/^In diesem Block/)).toBeVisible();
  },
});

/** One that never draws: after a spinner and words for the wait, it is said. */
export const DrawingNothing = meta.story({
  ...withCode("<script>const beds = [];</script>"),
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByText("Starting the Custom block…", {}, { timeout: 5000 }),
    ).toBeVisible();
    const says = await canvas.findByText(/hasn't drawn anything/, {}, { timeout: 9000 });
    await expect(says).toBeVisible();
  },
});

/** Find in Page looks through what shows, and so not through the code. */
export const FindingWords = meta.story({
  decorators: [withKeyboardShortcuts],
  ...withCode(habits),
  play: async ({ canvas }) => {
    await frameIn(canvas);
    await userEvent.keyboard("{Control>}f{/Control}");
    await userEvent.type(await canvas.findByRole("textbox", { name: "Find in Page" }), "border");
    await expect(await canvas.findByText("No matches")).toBeVisible();
  },
});

export const WithoutCode = meta.story({
  ...writingOn(page),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/no code yet/)).toBeVisible();
  },
});

const inFirefox = withCode(habits);
/** A browser that can't lock it in, such as Firefox or any on an iPhone: Loom doesn't start it. */
export const WhereItCantRun = meta.story({
  ...inFirefox,
  beforeEach: [
    inFirefox.beforeEach,
    () => {
      Object.defineProperty(navigator, "userAgentData", { value: undefined, configurable: true });
      return () => void Reflect.deleteProperty(navigator, "userAgentData");
    },
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(/from version 152 on/)).toBeVisible();
    await expect(framesIn(canvas)).toHaveLength(0);
  },
});
