import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { MarkedTextarea, Textarea } from "./textarea.tsx";

const meta = preview.meta({
  component: Textarea,
  args: { "aria-label": "Message", placeholder: "What should change?" },
  decorators: [
    (Story) => (
      <div className="w-96">
        <Story />
      </div>
    ),
  ],
});

export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Message" });
    await userEvent.type(field, "Make the checkout faster");
    await expect(field).toHaveValue("Make the checkout faster");
  },
});

export const Invalid = meta.story({
  args: { "aria-invalid": true, defaultValue: "wip" },
});

export const Disabled = meta.story({ args: { disabled: true } });

/** A Page's title, typed where it stands: a line that grows with its words. */
export const Title = meta.story({
  args: {
    variant: "title",
    rows: 1,
    "aria-label": "Page title",
    placeholder: "Untitled",
    defaultValue: "What grew where in the long summer",
  },
});

/** A picture's caption in a Page, typed where it stands. */
export const Caption = meta.story({
  args: {
    variant: "caption",
    rows: 1,
    "aria-label": "Caption",
    placeholder: "What it shows",
    defaultValue: "The beans along the fence, in the second week of July",
  },
});

/** Before it has any words. */
export const TitleWithoutWords = meta.story({
  args: { variant: "title", rows: 1, "aria-label": "Page title", placeholder: "Untitled" },
});

/** A Formula's line, with the letters that are wrong underlined, over as many lines as it takes. */
export const Marked = meta.story({
  render: () => (
    <MarkedTextarea
      aria-label="Formula"
      aria-invalid
      value="IF([Amount]>2,ROUND([Prise]*[Amount],2),[Price]*[Amount])"
      marked={{ from: 20, to: 27 }}
      onChange={() => {}}
    />
  ),
  play: async ({ canvas }) => {
    const field = canvas.getByRole("textbox", { name: "Formula" });
    const under = field.previousElementSibling as HTMLElement;
    await expect(under.querySelector("mark")).toHaveTextContent("[Prise]");
    // Both break their lines at the same letters.
    await expect(under.offsetHeight).toBe(field.offsetHeight);
    await expect(field.scrollHeight).toBeLessThanOrEqual(field.offsetHeight);
  },
});

/** Something is missing where nothing stands: the place itself is underlined. */
export const MarkedAtItsEnd = meta.story({
  render: () => (
    <MarkedTextarea
      aria-label="Formula"
      aria-invalid
      value="[Price]*"
      marked={{ from: 8, to: 8 }}
      onChange={() => {}}
    />
  ),
});
