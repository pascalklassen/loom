import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { MessageBox } from "./message-box.tsx";
import { Textarea } from "./textarea.tsx";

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

/** A quick note's words, in a MessageBox: that takes the ring. */
export const InAMessageBox = meta.story({
  args: {
    variant: "message",
    "aria-label": "Quick note",
    defaultValue: "Hand over the keys",
  },
  render: (args) => (
    <MessageBox>
      <Textarea {...args} />
    </MessageBox>
  ),
});

/** Before it has any words. */
export const TitleWithoutWords = meta.story({
  args: { variant: "title", rows: 1, "aria-label": "Page title", placeholder: "Untitled" },
});
