import { expect } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Command, CommandGroup, CommandItem, CommandList } from "./command.tsx";

/** A list of results in two groups, each group drawn as `variant` asks. */
function Results({ variant }: { variant: "default" | "rows" }) {
  return (
    <Command label="Results" className="w-80">
      <CommandList>
        <CommandGroup heading="Issues and PRs" variant={variant}>
          <CommandItem value="pr-14">#14 Fix the login redirect</CommandItem>
          <CommandItem value="issue-12">#12 Login fails on Safari</CommandItem>
        </CommandGroup>
        <CommandGroup heading="Branches" variant={variant}>
          <CommandItem value="branch-login-rework">
            <span className="font-mono">login-rework</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

const meta = preview.meta({ component: Results });

/** The kit's groups: padded, their headings shorter than a row. */
export const Default = meta.story({
  args: { variant: "default" },
  play: async ({ canvas }) => {
    const row = canvas.getByRole("option", { name: "login-rework" });
    await expect(row).toBeVisible();
    // A result shows the pointer (globals.css), though cmdk marks it data-disabled="false".
    await expect(getComputedStyle(row).cursor).toBe("pointer");
  },
});

/**
 * New Workspace's Create From results: no padding, and each heading as tall as
 * a row, so every row of the list is 32 px.
 */
export const Rows = meta.story({
  args: { variant: "rows" },
  play: async ({ canvas, canvasElement }) => {
    const heights = [...canvasElement.querySelectorAll("[cmdk-group-heading], [cmdk-item]")].map(
      (row) => row.getBoundingClientRect().height,
    );
    await expect(heights).toEqual([32, 32, 32, 32, 32]);
    await expect(canvas.getByRole("option", { name: "login-rework" })).toBeVisible();
  },
});
