import { expect, fireEvent, screen, waitFor, within } from "storybook/test";
import { cornerMore } from "../../.storybook/app-at.ts";
import {
  type Canvas,
  caretIn,
  type Loaded,
  textOf,
  writingOn,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { useOpenSections } from "./open-sections.ts";
import { docOf, fold, heading, line, pageIds, samplePage } from "./page-samples.ts";

// The outline of an open Page: thin lines at its right edge, which open into its headings,
// and on a phone a list in its "…".

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);
const phone = { globals: { viewport: { value: "phone" } } };
const much = (about: string) =>
  Array.from({ length: 6 }, () =>
    line(
      `${about} need a deep soil, and water in the dry weeks of June. What the frost takes in April is sown again in May, so keep a third of the seed back until then.`,
    ),
  );
const spec = docOf(
  line("What goes where, and when."),
  heading(1, "North bed"),
  ...much("Peas"),
  heading(2, "Supports along the old fence, and what to do about the two posts that are rotten"),
  ...much("Beans"),
  heading(3, "Netting"),
  ...much("Nets"),
  heading(1, "South bed"),
  ...much("Tomatoes"),
  fold("Left for later", heading(2, "The slope"), ...much("Berries")),
  heading(1, "What to buy"),
  ...much("Seeds"),
);

/** The Page with this text, and all its sections shut. */
function writing(doc = spec, on = page) {
  const story = writingOn(on, doc);
  return {
    ...story,
    beforeEach: (context: { loaded: Loaded }) => {
      useOpenSections.setState({ pages: {} });
      return story.beforeEach(context);
    },
  };
}

const lines = (canvas: Canvas) => canvas.findByRole("button", { name: "Outline" });
const list = () => screen.findByRole("dialog", { name: "Outline" });
const listIsGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog", { name: "Outline" })).toBeNull());
const headingIn = async (canvas: Canvas, name: string) =>
  within(await textOf(canvas)).getByRole("heading", { name });
const nowIn = (inside: HTMLElement) =>
  within(inside)
    .getAllByRole("button")
    .filter((each) => each.ariaCurrent === "location")
    .map((each) => each.textContent);
/** At the top of what is in sight. */
const isAtTheTop = async (canvas: Canvas, name: string) =>
  waitFor(async () => {
    const main = canvas.getByRole("main").getBoundingClientRect();
    const { top } = (await headingIn(canvas, name)).getBoundingClientRect();
    await expect(Math.round(top - main.top)).toBe(24);
  });

/** A line for each heading, at the Page's edge, in the middle of what is in sight. */
export const AtTheEdge = meta.story({
  ...writing(),
  play: async ({ canvas }) => {
    const button = await lines(canvas);
    await expect(button.children).toHaveLength(6);
    const main = canvas.getByRole("main").getBoundingClientRect();
    const box = button.getBoundingClientRect();
    await expect(main.right - box.right).toBeLessThan(24);
    await expect(Math.abs(box.top + box.height / 2 - (main.top + main.height / 2))).toBeLessThan(4);
  },
});

/** The pointer rests on them: the headings, without taking the caret from who is writing. */
export const RestedOn = meta.story({
  ...writing(),
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    caretIn(within(text).getByText("What goes where, and when."), 4);
    await userEvent.hover(await lines(canvas));
    const names = within(await list())
      .getAllByRole("button")
      .map(({ textContent }) => textContent);
    await expect(names).toEqual([
      "North bed",
      "Supports along the old fence, and what to do about the two posts that are rotten",
      "Netting",
      "South bed",
      "The slope",
      "What to buy",
    ]);
    await expect(text).toHaveFocus();
  },
});

/** It goes when the pointer does. */
export const LeftAgain = meta.story({
  ...writing(),
  play: async ({ canvas, userEvent }) => {
    const button = await lines(canvas);
    await userEvent.hover(button);
    await list();
    await userEvent.unhover(button);
    await listIsGone();
  },
});

/** A press on a heading goes there, with the caret in it, and its line is the one in ink. */
export const Jumping = meta.story({
  ...writing(),
  play: async ({ canvas, userEvent }) => {
    const button = await lines(canvas);
    await userEvent.hover(button);
    await userEvent.click(within(await list()).getByRole("button", { name: "South bed" }));
    await listIsGone();
    await isAtTheTop(canvas, "South bed");
    await expect(await textOf(canvas)).toHaveFocus();
    await waitFor(() => expect(button.querySelectorAll("[data-now]")).toHaveLength(1));
    await expect(button.children[3]!.querySelector("[data-now]")).not.toBeNull();
    // The caret is there too.
    await userEvent.keyboard("The ");
    await waitFor(async () => expect(await headingIn(canvas, "The South bed")).toBeVisible());
  },
});

/** With the keyboard: the list takes the focus, and gives it back on Escape. */
export const ByKeyboard = meta.story({
  ...writing(),
  play: async ({ canvas, userEvent }) => {
    const button = await lines(canvas);
    button.focus();
    await userEvent.keyboard("{Enter}");
    const first = within(await list()).getByRole("button", { name: "North bed" });
    await waitFor(() => expect(first).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await listIsGone();
    await expect(button).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await list();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await isAtTheTop(canvas, "Netting");
  },
});

/** One in a section that is shut: it opens. */
export const IntoAShutSection = meta.story({
  ...writing(),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await lines(canvas));
    await userEvent.click(within(await list()).getByRole("button", { name: "The slope" }));
    await isAtTheTop(canvas, "The slope");
    await expect(await headingIn(canvas, "The slope")).toBeVisible();
  },
});

/** Scrolled by hand, the list says under which heading the person is reading. */
export const WhereOneIs = meta.story({
  ...writing(),
  globals: { language: "de-DE" },
  play: async ({ canvas, userEvent }) => {
    const target = await headingIn(canvas, "Netting");
    canvas.getByRole("main").scrollTop = target.offsetTop + 200;
    const button = await canvas.findByRole("button", { name: "Gliederung" });
    await userEvent.click(button);
    const open = await screen.findByRole("dialog", { name: "Gliederung" });
    await waitFor(() => expect(nowIn(open)).toEqual(["Netting"]));
  },
});

/** A great many: the lines stay on the page, and the list opens where the person is in it. */
export const Many = meta.story({
  ...writing(
    docOf(
      ...Array.from({ length: 90 }, (_, index) => [
        heading(index % 6 === 0 ? 1 : 2, `Part ${index + 1}`),
        line("A line about it."),
      ]).flat(),
    ),
  ),
  play: async ({ canvas, userEvent }) => {
    const button = await lines(canvas);
    const seen = canvas.getByRole("main");
    const main = seen.getBoundingClientRect();
    await expect(button.getBoundingClientRect().height).toBeLessThan(main.height);
    seen.scrollTop = (await headingIn(canvas, "Part 60")).offsetTop;
    await waitFor(() => expect(button.querySelector("[data-now]")).not.toBeNull());
    await userEvent.click(button);
    const open = await list();
    await waitFor(() =>
      expect(within(open).getByRole("button", { current: "location" })).toHaveFocus(),
    );
    await expect(open.scrollTop).toBeGreaterThan(0);
    await expect(open.scrollHeight).toBeGreaterThan(open.clientHeight);
    await expect(open.getBoundingClientRect().height).toBeLessThan(main.height);
  },
});

/** A chat lies where they would be: the headings are in the "…" then. */
export const BesideAChat = meta.story({
  ...writing(),
  play: async ({ canvas, userEvent }) => {
    await lines(canvas);
    await userEvent.click(await canvas.findByRole("button", { name: "Ask Claude" }));
    await canvas.findByRole("complementary", { name: "Chat" });
    await waitFor(() => expect(canvas.queryByRole("button", { name: "Outline" })).toBeNull());
    await userEvent.click(await cornerMore(canvas));
    (await screen.findByRole("menuitem", { name: "Outline" })).focus();
    await userEvent.keyboard("{ArrowRight}");
    (await screen.findByRole("menuitem", { name: "South bed" })).focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(async () => expect(await textOf(canvas)).toHaveFocus());
  },
});

/** With one heading there is nothing to jump between. A second one brings the lines. */
export const FromTwoHeadingsOn = meta.story({
  ...writing(docOf(heading(1, "North bed"), line("Peas along the fence."), line("South bed"))),
  play: async ({ canvas, userEvent }) => {
    const last = within(await textOf(canvas)).getByText("South bed");
    await expect(canvas.queryByRole("button", { name: "Outline" })).toBeNull();
    caretIn(last, 0);
    await userEvent.keyboard("# ");
    await expect((await lines(canvas)).children).toHaveLength(2);
  },
});

/** A phone has the headings in the Page's "…", and no keyboard comes up over what was jumped to. */
export const OnAPhone = meta.story({
  ...writing(),
  ...phone,
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await expect(canvas.queryByRole("button", { name: "Outline" })).toBeNull();
    await userEvent.click(await cornerMore(canvas));
    const item = await screen.findByRole("menuitem", { name: "Outline" });
    fireEvent.click(item);
    await userEvent.click(await screen.findByRole("menuitem", { name: "South bed" }));
    await isAtTheTop(canvas, "South bed");
  },
});

/** The list of a phone, which leaves its menu where it was. */
export const ListOnAPhone = meta.story({
  ...writing(),
  ...phone,
  parameters: {
    ...writing().parameters,
    // Radix hides the page behind an open menu from screen readers and keeps the focus in the menu.
    a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
  },
  play: async ({ canvas, userEvent }) => {
    await textOf(canvas);
    await userEvent.click(await cornerMore(canvas));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Outline" }));
    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: "What to buy" })).toBeVisible(),
    );
  },
});
