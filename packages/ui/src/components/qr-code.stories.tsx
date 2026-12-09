import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { QrCode } from "./qr-code.tsx";

const meta = preview.meta({
  component: QrCode,
  tags: ["ai-generated"],
  decorators: [
    (Story) => (
      <div className="w-56">
        <Story />
      </div>
    ),
  ],
});

export const SignInLink = meta.story({
  args: {
    value: "https://loom.example-tailnet.ts.net/login#Wq3vY0dXo2Rk9nH1tE7aZg",
    label: "Sign-in link",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("img", { name: "Sign-in link" })).toBeVisible();
  },
});

export const ShortValue = meta.story({
  args: { value: "https://localhost:7420", label: "Local address" },
});
