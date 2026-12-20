import {
  Files,
  FolderTree,
  GitBranch,
  MessageSquare,
  PanelLeft,
  Plus,
  Search as SearchIcon,
  Trash2,
} from "lucide-react";
import { expect, fn, waitFor } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";

const meta = preview.meta({
  component: Button,
  tags: ["ai-generated"],
  args: { children: "Create project", onClick: fn() },
});

export const Default = meta.story({
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Create project" }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
});

export const Secondary = meta.story({ args: { variant: "secondary" } });

export const Outline = meta.story({ args: { variant: "outline", children: "Checkout" } });

export const Ghost = meta.story({ args: { variant: "ghost", children: "Cancel" } });

export const Destructive = meta.story({
  args: { variant: "destructive", children: "Remove worktree" },
});

export const Link = meta.story({
  args: { variant: "link", children: "Open in browser" },
});

/** The workbench's palette button, drawn as a search field. */
export const Search = meta.story({
  args: {
    variant: "search",
    size: "sm",
    className: "w-80",
    children: (
      <>
        <SearchIcon />
        Search or run a command
      </>
    ),
  },
});

/** The workbench's area toggles: pressed while the area shows. */
export const Toggle = meta.story({
  args: {
    variant: "toggle",
    size: "icon-sm",
    "aria-label": "Left area",
    "aria-pressed": true,
    children: <PanelLeft />,
  },
  play: async ({ args, canvas, userEvent }) => {
    const toggle = canvas.getByRole("button", { name: "Left area" });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(toggle);
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
});

/** New Workspace's Create From tabs: icons, the selected one marked by a line underneath. */
export const Tab = meta.story({
  args: { variant: "tab", size: "icon-thumb" },
  render: (args) => (
    <div role="tablist" aria-label="Create from" className="flex gap-0.5">
      {[
        { label: "Anything", icon: <SearchIcon />, selected: true },
        { label: "Branches", icon: <GitBranch />, selected: false },
      ].map(({ label, icon, selected }) => (
        <Button key={label} {...args} role="tab" aria-label={label} aria-selected={selected}>
          {icon}
        </Button>
      ))}
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("tab", { name: "Anything", selected: true })).toBeVisible();
    await expect(canvas.getByRole("tab", { name: "Branches", selected: false })).toBeVisible();
  },
});

/** The phone's panel switcher: icon over label, the panel showing marked by a line on top. */
export const Switcher = meta.story({
  args: { variant: "switcher", size: "switcher" },
  render: (args) => (
    <nav aria-label="Panels" className="flex w-90 border-t bg-chrome">
      {[
        { label: "Workspaces", icon: <FolderTree />, current: false },
        { label: "Files", icon: <Files />, current: true },
        { label: "Changes", icon: <GitBranch />, current: false },
        { label: "Agent", icon: <MessageSquare />, current: false },
      ].map(({ label, icon, current }) => (
        <Button
          key={label}
          {...args}
          className="flex-1"
          aria-current={current ? "true" : undefined}
        >
          {icon}
          <span className="max-w-full truncate">{label}</span>
        </Button>
      ))}
    </nav>
  ),
  play: async ({ args, canvas, userEvent }) => {
    const files = canvas.getByRole("button", { name: "Files" });
    await expect(files).toHaveAttribute("aria-current", "true");
    // A thumb's height: 44 px or more.
    await expect(files.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await userEvent.click(canvas.getByRole("button", { name: "Agent" }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
});

export const WithIcon = meta.story({
  args: {
    children: (
      <>
        <Plus />
        New task
      </>
    ),
  },
});

export const Small = meta.story({ args: { size: "sm", variant: "outline", children: "Commit" } });

export const IconOnly = meta.story({
  args: { size: "icon", variant: "ghost", "aria-label": "Delete", children: <Trash2 /> },
});

export const Disabled = meta.story({
  args: { disabled: true },
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button", { name: "Create project" });
    await expect(button).toBeDisabled();
    // A withheld button keeps the arrow (globals.css).
    await expect(getComputedStyle(button).cursor).not.toBe("pointer");
  },
});

/** Every size side by side, as the old fixture showed them. */
export const Sizes = meta.story({
  render: () => (
    <div className="flex flex-col gap-3">
      {(["xs", "sm", "answer", "default", "lg"] as const).map((size) => (
        <div key={size} className="flex items-center gap-2">
          <span className="w-24 text-2xs text-muted-foreground">{size}</span>
          <Button size={size} variant="outline">
            <GitBranch />
            Checkout
          </Button>
          <Button size={size}>Commit</Button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <span className="w-24 text-2xs text-muted-foreground">icon</span>
        {(["icon-xs", "icon-sm", "icon", "icon-lg", "icon-xs-thumb", "icon-thumb"] as const).map(
          (size) => (
            <Button key={size} size={size} variant="ghost" aria-label="Delete">
              <Trash2 />
            </Button>
          ),
        )}
      </div>
    </div>
  ),
});

/**
 * The thumb sizes: dense under a mouse, as here, and at least 44 px on a
 * touch screen (their `pointer-coarse:` classes).
 */
export const ThumbSizes = meta.story({
  render: () => (
    <div className="flex items-center gap-2">
      <Button size="icon-xs-thumb" variant="ghost" aria-label="Add a Project">
        <Plus />
      </Button>
      <Button size="icon-thumb" variant="ghost" aria-label="Search or run a command">
        <SearchIcon />
      </Button>
    </div>
  ),
  play: async ({ canvas }) => {
    const thumb = (name: string) => canvas.getByRole("button", { name }).className;
    await expect(thumb("Add a Project")).toContain("pointer-coarse:size-11");
    await expect(thumb("Search or run a command")).toContain("pointer-coarse:size-11");
  },
});

export const CssCheck = meta.story({
  // The expected value is the light theme's, so the dark test run checks it in light too.
  globals: { theme: "light" },
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button", { name: "Create project" });
    // The default variant is bg-primary, --primary in tokens.css (light): fails if
    // the ui kit's stylesheet or Tailwind did not load.
    // waitFor: the theme decorator swaps the <html> class after the first render.
    await waitFor(() =>
      expect(getComputedStyle(button).backgroundColor).toBe("oklch(0.235 0.008 271)"),
    );
    // Tailwind 4 leaves buttons on the arrow; globals.css gives them the pointer.
    await expect(getComputedStyle(button).cursor).toBe("pointer");
  },
});
