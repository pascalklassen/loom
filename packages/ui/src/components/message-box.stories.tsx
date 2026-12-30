import { ArrowUp, Paperclip } from "lucide-react";
import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import { MessageBox, MessageBoxBar, MessageBoxField } from "./message-box.tsx";

const meta = preview.meta({
  component: MessageBox,
  decorators: [
    (Story) => (
      <div className="w-96 p-4">
        <Story />
      </div>
    ),
  ],
});

function Box({ text, dropping }: { text?: string; dropping?: boolean }) {
  return (
    <MessageBox data-dropping={dropping || undefined}>
      <MessageBoxField placeholder={text ? undefined : "What should change?"}>
        {/* The editor of the chat (apps/web/src/chats/message-field.tsx) stands here. */}
        <div
          role="textbox"
          aria-multiline="true"
          aria-label="Message"
          contentEditable
          suppressContentEditableWarning
        >
          {text}
        </div>
      </MessageBoxField>
      <MessageBoxBar>
        <Button variant="ghost" size="icon-sm" aria-label="Attach files">
          <Paperclip />
        </Button>
        <span className="flex-1" />
        <Button size="send" aria-label="Send" disabled={!text}>
          <ArrowUp />
        </Button>
      </MessageBoxBar>
    </MessageBox>
  );
}

/** Empty: one line high, with nothing to send. */
export const Empty = meta.story({ render: () => <Box /> });

/** The box's line darkens while the person writes, without a ring, and it grows with its words. */
export const Written = meta.story({
  render: () => <Box text={"Make the checkout faster.\nIt waits for the address twice."} />,
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole("textbox", { name: "Message" });
    const { height } = field.getBoundingClientRect();
    await userEvent.type(field, "{Shift>}{Enter}{Enter}{/Shift}Then measure it.");
    await expect(field).toHaveFocus();
    const box = field.closest("[data-slot=message-box]")!;
    await expect(getComputedStyle(box).outlineWidth).toBe("1px");
    await expect(field.getBoundingClientRect().height).toBeGreaterThan(height);
  },
});

/** Something it takes is held over it. */
export const Dropping = meta.story({ render: () => <Box dropping /> });
