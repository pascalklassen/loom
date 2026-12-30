import { expect, waitFor, within } from "storybook/test";
import { body, gardenJobs, known, phone } from "../../.storybook/database-story.ts";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { Canvas, Loaded } from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { buying, fiveToBuy, jobs } from "./database-samples.ts";

// A row's own page without the Properties the person hid: they are folded away under the
// others, and come back from there, from their panel or from the list of all of them.

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  decorators: [withKeyboardShortcuts],
});

const each = { ...buying.each, hidden: true };
const cost = { ...jobs.cost, hidden: true };
const properties = [buying.price, buying.amount, each, jobs.due, cost];
const [row] = fiveToBuy;
const onItsPage = (all = properties) =>
  gardenJobs({ rows: fiveToBuy, properties: all, at: row!.page });

const isHidden = (loaded: Loaded, id: string) =>
  known(loaded).setup.properties.find((property) => property.id === id)?.hidden === true;
const names = async (canvas: Canvas, list = "Properties") =>
  [...(await canvas.findByLabelText(list)).querySelectorAll("dt")].map(
    ({ textContent }) => textContent,
  );
const shut = "2 hidden Properties";

/** Two are folded away, and one press shows them where they can be read and filled in. */
export const TwoHidden = meta.story({
  ...onItsPage(),
  play: async ({ canvas, userEvent }) => {
    await expect(await names(canvas)).toEqual(["Due", "Price", "Amount"]);
    const fold = canvas.getByRole("button", { name: shut });
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(fold);
    await expect(await names(canvas, "Hidden Properties")).toEqual([cost.name, each.name]);
  },
});

export const TwoHiddenOnAPhone = TwoHidden.extend({ globals: phone });

/** Before anyone opens them. */
export const FoldedAway = meta.story({
  ...onItsPage(),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: shut })).toBeVisible();
  },
});

/** Every one is hidden: the page says so in one line. */
export const AllHidden = meta.story({
  ...onItsPage([{ ...jobs.due, hidden: true }, cost]),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: shut })).toBeVisible();
    await expect(await names(canvas)).toEqual([]);
  },
});

/** From its own panel: it stays until that is shut, and the focus goes on to the fold. */
export const HidingOne = meta.story({
  ...onItsPage([buying.price, buying.amount, buying.each]),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(await canvas.findByRole("button", { name: buying.each.name }));
    const panel = within(await body().findByRole("dialog", { name: "Formula" }));
    await userEvent.click(panel.getByRole("switch", { name: "Show on a row's page" }));
    await waitFor(() => expect(isHidden(loaded, each.id)).toBe(true));
    await expect(panel.getByRole("switch")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    const fold = await canvas.findByRole("button", { name: "1 hidden Property" });
    await waitFor(() => expect(fold).toHaveFocus());
    await expect(await names(canvas)).toEqual([buying.price.name, buying.amount.name]);
  },
});

/** The list of all has a switch for each, to hide several at once. */
export const ChoosingWhichShow = meta.story({
  ...onItsPage(),
  play: async ({ canvas, userEvent, loaded }) => {
    await userEvent.click(
      await canvas.findByRole("button", { name: "Choose which Properties show" }),
    );
    const panel = within(await body().findByRole("dialog", { name: "On a row's page" }));
    await userEvent.click(panel.getByRole("switch", { name: `Show ${jobs.due.name}` }));
    await waitFor(() => expect(isHidden(loaded, jobs.due.id)).toBe(true));
    await userEvent.click(panel.getByRole("switch", { name: `Show ${cost.name}` }));
    await waitFor(() => expect(isHidden(loaded, cost.id)).toBe(false));
    await expect(
      within(panel.getByRole("list", { name: "Hidden" })).getAllByRole("listitem"),
    ).toHaveLength(2);
  },
});

export const ChoosingOnAPhone = ChoosingWhichShow.extend({ globals: phone });
