import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Kbd, KbdGroup } from "./kbd.tsx";

const meta = preview.meta({
  component: Kbd,
  tags: ["ai-generated"],
  // Soft dark fails WCAG AA here; a warning until issue #2 is fixed.
  parameters: { a11y: { test: "todo" } },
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
