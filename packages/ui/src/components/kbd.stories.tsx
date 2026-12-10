import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Kbd, KbdGroup } from "./kbd.tsx";

const meta = preview.meta({
  component: Kbd,
  tags: ["ai-generated"],
});

export const Single = meta.story({ args: { children: "Ctrl+," } });

export const MacChord = meta.story({ args: { children: "⌘K" } });

export const Group = meta.story({
  render: () => (
    <KbdGroup>
      <Kbd>Ctrl</Kbd>
      <Kbd>Shift</Kbd>
      <Kbd>P</Kbd>
    </KbdGroup>
  ),
});
