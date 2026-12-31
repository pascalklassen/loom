import { applyTheme } from "@loom/ui/lib/document-theme";
import { loomTheme, resolveTheme } from "@loom/ui/lib/theme";
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Files,
  GitBranch,
  Plus,
  Search as SearchIcon,
  Trash2,
} from "lucide-react";
import { expect, fn, waitFor } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import { Kbd } from "./kbd.tsx";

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

/** The ring is for who moves with the keyboard: a click shows none, nor does a key after it. */
export const RingFromTheKeyboard = meta.story({
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole("button", { name: "Create project" });
    const ring = () => getComputedStyle(button).getPropertyValue("--tw-ring-shadow");
    await userEvent.click(button);
    await userEvent.keyboard("a");
    await expect(button).toHaveFocus();
    await expect(ring()).not.toContain("3px");
    await userEvent.tab();
    await userEvent.tab({ shift: true });
    await expect(button).toHaveFocus();
    await expect(ring()).toContain("3px");
  },
});

export const Secondary = meta.story({ args: { variant: "secondary" } });

export const Outline = meta.story({ args: { variant: "outline", children: "Checkout" } });

/** On a picture in a Page, whatever its colours are. */
export const OnPicture = meta.story({
  args: { variant: "on-picture", size: "icon-sm", "aria-label": "Delete", children: <Trash2 /> },
  decorators: [
    (Story) => (
      <div className="w-40 bg-primary p-2 text-right">
        <Story />
      </div>
    ),
  ],
});

export const Ghost = meta.story({ args: { variant: "ghost", children: "Cancel" } });

export const Destructive = meta.story({
  args: { variant: "destructive", children: "Remove worktree" },
});

export const Link = meta.story({
  args: { variant: "link", children: "Open in browser" },
});

/** Code's area toggles: pressed while the area shows. */
export const Toggle = meta.story({
  args: {
    variant: "toggle",
    size: "icon-sm",
    "aria-label": "Side by side",
    "aria-pressed": true,
    children: <Columns2 />,
  },
  play: async ({ args, canvas, userEvent }) => {
    const toggle = canvas.getByRole("button", { name: "Side by side" });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(toggle);
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
});

/** The Views over a Database's rows: the one that shows is filled. */
export const Pill = meta.story({
  args: { variant: "pill", size: "pill", role: "tab" },
  render: (args) => (
    <div role="tablist" aria-label="Views" className="flex gap-0.5">
      {["All jobs", "Still to do"].map((label) => (
        <Button key={label} {...args} aria-selected={label === "All jobs"}>
          {label}
        </Button>
      ))}
    </div>
  ),
  play: async ({ canvas }) => {
    const shown = canvas.getByRole("tab", { name: "All jobs", selected: true });
    const other = canvas.getByRole("tab", { name: "Still to do", selected: false });
    await expect(getComputedStyle(shown).backgroundColor).not.toBe(
      getComputedStyle(other).backgroundColor,
    );
  },
});

/** A few choices side by side, the picked one on the chosen fill, as Settings' Appearance. */
export const Choice = meta.story({
  args: { variant: "choice", size: "sm" },
  render: (args) => (
    <div role="group" aria-label="Appearance" className="flex gap-1">
      {["System", "Light", "Dark"].map((label) => (
        <Button key={label} {...args} aria-pressed={label === "Dark"}>
          {label}
        </Button>
      ))}
    </div>
  ),
  play: async ({ canvas }) => {
    const picked = canvas.getByRole("button", { name: "Dark", pressed: true });
    const other = canvas.getByRole("button", { name: "Light", pressed: false });
    await expect(getComputedStyle(picked).backgroundColor).not.toBe(
      getComputedStyle(other).backgroundColor,
    );
  },
});

/** New Workspace's Create From tabs: icons, the selected one marked by a line underneath. */
export const Tab = meta.story({
  args: { variant: "tab", size: "icon-sm" },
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

/** Files and Changes over Code's right sidebar: the one that shows is filled. */
export const Section = meta.story({
  args: { variant: "section", size: "sm" },
  render: (args) => (
    <div role="group" aria-label="Show" className="flex w-68 gap-0.5 bg-sidebar p-2">
      {[
        { label: "Files", icon: <Files />, shown: true },
        { label: "Changes", icon: <GitBranch />, shown: false },
      ].map(({ label, icon, shown }) => (
        <Button key={label} {...args} aria-pressed={shown}>
          {icon}
          {label}
        </Button>
      ))}
    </div>
  ),
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("button", { name: "Files" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(canvas.getByRole("button", { name: "Changes" }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
});

/** When a Workspace landed, on its line in a Page: it folds open under it. */
export const Fold = meta.story({
  args: {
    variant: "fold",
    size: "sm",
    "aria-expanded": false,
    children: (
      <>
        Landed yesterday, #12
        <ChevronRight />
      </>
    ),
  },
});

/** The branch in Code's status line, which leads to Changes. */
export const Status = meta.story({
  args: {
    variant: "status",
    size: "xs",
    children: (
      <>
        <GitBranch />
        loom/crossfade
      </>
    ),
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

/** One the person put there: a Button of a row, or for new rows in a Page. Paler than the main one. */
export const Own = meta.story({
  args: {
    variant: "own",
    children: (
      <>
        <Plus />
        Add an expense
      </>
    ),
  },
});

/** Over a Page Claude writes on. */
export const Working = meta.story({
  args: { variant: "working", size: "sm", children: "Claude is editing" },
});

export const Small = meta.story({ args: { size: "sm", variant: "outline", children: "Commit" } });

/** A quick note's Save in a compact theme: some of the button shows all around the shortcut. */
export const ShortcutInACompactTheme = meta.story({
  args: { size: "sm" },
  render: (args) => (
    <Button {...args}>
      Save
      <Kbd>Ctrl+Enter</Kbd>
    </Button>
  ),
  beforeEach: () => {
    applyTheme(resolveTheme({ density: "compact" }));
    return () => applyTheme(loomTheme);
  },
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button").getBoundingClientRect();
    const shortcut = canvas.getByText("Ctrl+Enter").getBoundingClientRect();
    await expect(button.height).toBe(24);
    await expect(shortcut.top - button.top).toBeGreaterThanOrEqual(4);
    await expect(button.bottom - shortcut.bottom).toBeGreaterThanOrEqual(4);
  },
});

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

/** Four in one line of a narrow panel: a calendar's quick days. */
export const Sharing = meta.story({
  render: () => (
    <div className="flex w-75">
      {["Today", "Tomorrow", "In a week", "No date"].map((day) => (
        <Button key={day} variant="choice" size="share" aria-pressed={day === "Today"}>
          {day}
        </Button>
      ))}
    </div>
  ),
});

/** Every size side by side, as the old fixture showed them. */
export const Sizes = meta.story({
  render: () => (
    <div className="flex flex-col gap-3">
      {(["xs", "sm", "default", "lg"] as const).map((size) => (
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
        {(["icon-xs", "icon-sm", "icon", "icon-lg"] as const).map((size) => (
          <Button key={size} size={size} variant="ghost" aria-label="Delete">
            <Trash2 />
          </Button>
        ))}
      </div>
    </div>
  ),
});

/** What it does, and beside it what else it can do: the two halves of one button. */
export const Split = meta.story({
  render: () => (
    <span className="flex">
      <Button size="sm-split">New</Button>
      <Button size="icon-split" aria-label="Templates">
        <ChevronDown />
      </Button>
    </span>
  ),
  play: async ({ canvas }) => {
    const [what, more] = ["New", "Templates"].map((name) => canvas.getByRole("button", { name }));
    // Nothing of the page shows between them: they touch, and no clear border parts their fills.
    await expect(more!.getBoundingClientRect().left).toBe(what!.getBoundingClientRect().right);
    await expect(getComputedStyle(what!).borderRightWidth).toBe("0px");
    await expect(getComputedStyle(more!).borderLeftWidth).toBe("0px");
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
    await waitFor(() => expect(getComputedStyle(button).backgroundColor).toBe("rgb(19, 105, 203)"));
    // Tailwind 4 leaves buttons on the arrow; globals.css gives them the pointer.
    await expect(getComputedStyle(button).cursor).toBe("pointer");
  },
});
