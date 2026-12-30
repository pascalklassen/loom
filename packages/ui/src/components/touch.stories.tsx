import { applyTheme } from "@loom/ui/lib/document-theme";
import { loomTheme, resolveTheme } from "@loom/ui/lib/theme";
import { GitBranch, Search, Smile, Trash2 } from "lucide-react";
import { expect, fn, waitFor, within } from "storybook/test";
import preview from "../../../../apps/web/.storybook/preview.tsx";
import { Button } from "./button.tsx";
import { Checkbox } from "./checkbox.tsx";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "./command.tsx";
import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "./context-menu.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu.tsx";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "./input-group.tsx";
import { Input } from "./input.tsx";
import { RadioGroup, RadioGroupItem } from "./radio-group.tsx";
import { toast, Toaster } from "./sonner.tsx";
import { Switch } from "./switch.tsx";
import { Textarea } from "./textarea.tsx";

// The kit's controls as a touch screen draws them, and as a mouse does. A story
// at the phone's or the tablet's viewport is drawn under touch, and its test
// fails on any control under 44 px (apps/web/.storybook/touch-targets.ts).

const textSizes = ["xs", "sm", "default", "lg"] as const;
const iconSizes = ["icon-xs", "icon-sm", "icon", "icon-lg", "send"] as const;
const groupSizes = ["xs", "sm", "icon-xs", "icon-sm"] as const;

/** Every control of the kit that is on the page itself, in every size. */
function Controls() {
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {textSizes.map((size) => (
          <Button key={size} size={size} variant="outline">
            <GitBranch />
            {size}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {iconSizes.map((size) => (
          <Button key={size} size={size} variant="outline" aria-label={size}>
            <Trash2 />
          </Button>
        ))}
      </div>
      <Input aria-label="Project name" defaultValue="loom" />
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput aria-label="Find" placeholder="Find" />
      </InputGroup>
      {groupSizes.map((size) => (
        <InputGroup key={size}>
          <InputGroupInput aria-label={`Field with ${size}`} placeholder="Name" />
          <InputGroupAddon align="inline-end">
            <InputGroupButton size={size} aria-label={`Emoji, ${size}`}>
              <Smile />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      ))}
      <Textarea aria-label="Message" placeholder="What should change?" />
      <div className="flex items-center gap-8">
        <Switch aria-label="Bare switch" />
        <Checkbox aria-label="Bare checkbox" />
      </div>
      <Switch>Create more</Switch>
      <Checkbox>Run setup</Checkbox>
      <RadioGroup aria-label="How to land" defaultValue="local">
        <RadioGroupItem value="local">Merge here</RadioGroupItem>
        <RadioGroupItem value="pr" description="Pushes the branch and opens a PR on GitHub.">
          Through a pull request
        </RadioGroupItem>
      </RadioGroup>
      <Command label="Results" className="h-auto shadow-card">
        <CommandInput placeholder="Search" />
        <CommandList>
          <CommandGroup heading="Branches">
            <CommandItem>login-rework</CommandItem>
            <CommandItem>login-tests</CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
      <ul aria-label="Rows">
        <li>
          <button type="button" className="flex h-row w-full items-center rounded-lg px-2">
            A row in a side area
          </button>
        </li>
        <li>
          <button type="button" className="flex min-h-list-row w-full items-center rounded-lg px-2">
            A row in a list on a page
          </button>
        </li>
      </ul>
    </div>
  );
}

const meta = preview.meta({ render: () => <Controls /> });

/** At a phone's width, under touch: everything a thumb answers is 44 px tall. */
export const OnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "xs" })).toBeVisible();
    // The page fits the phone, larger as its controls are.
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
    // The results scroll to their first one as they appear; the picture is of all of it.
    window.scrollTo(0, 0);
  },
});

/** At a tablet's width too: it is the touch that counts, not the width. */
export const OnATablet = meta.story({
  globals: { viewport: { value: "tablet" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "xs" })).toBeVisible();
  },
});

const heightIn = (canvas: ReturnType<typeof within>) => (role: string, name: string) =>
  canvas.getByRole(role, { name }).getBoundingClientRect().height;

/** With a mouse, each keeps its dense size. */
export const WithAMouse = meta.story({
  play: async ({ canvas }) => {
    const height = heightIn(canvas);
    await expect(
      [...textSizes, ...iconSizes].map((size) => [size, height("button", size)]),
    ).toEqual([
      ["xs", 24],
      ["sm", 28],
      ["default", 32],
      ["lg", 36],
      ["icon-xs", 24],
      ["icon-sm", 28],
      ["icon", 32],
      ["icon-lg", 36],
      ["send", 32],
    ]);
    await expect(height("textbox", "Project name")).toBe(32);
    await expect(height("switch", "Bare switch")).toBe(16);
    await expect(height("checkbox", "Bare checkbox")).toBe(16);
    await expect(height("option", "login-tests")).toBe(32);
    await expect(height("button", "A row in a side area")).toBe(30);
    await expect(height("button", "A row in a list on a page")).toBe(38);
  },
});

/** With a mouse in a compact theme, buttons and fields are smaller, as rows are; none is under 24 px. */
export const InACompactTheme = meta.story({
  beforeEach: () => {
    applyTheme(resolveTheme({ density: "compact" }));
    return () => applyTheme(loomTheme);
  },
  play: async ({ canvas }) => {
    const height = heightIn(canvas);
    await expect(
      [...textSizes, ...iconSizes].map((size) => [size, height("button", size)]),
    ).toEqual([
      ["xs", 24],
      ["sm", 24],
      ["default", 28],
      ["lg", 32],
      ["icon-xs", 24],
      ["icon-sm", 24],
      ["icon", 28],
      ["icon-lg", 32],
      ["send", 28],
    ]);
    await expect(height("textbox", "Project name")).toBe(28);
    // A line of text and the room around it are a fraction of a pixel more.
    await expect(height("option", "login-tests")).toBeCloseTo(28, 0);
    await expect(height("button", "A row in a side area")).toBe(26);
  },
});

/** The same theme on a phone: a thumb's height all the same. */
export const InACompactThemeOnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  beforeEach: () => {
    applyTheme(resolveTheme({ density: "compact" }));
    return () => applyTheme(loomTheme);
  },
  play: async ({ canvas }) => {
    const height = heightIn(canvas);
    await expect(height("button", "sm")).toBe(44);
    await expect(height("button", "icon-sm")).toBe(44);
    await expect(height("textbox", "Project name")).toBe(44);
  },
});

/** A menu opened from a button, with an item, a withheld one and a submenu. */
function OpenMenu() {
  return (
    <DropdownMenu defaultOpen modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">Layout</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem>Default layout</DropdownMenuItem>
        <DropdownMenuItem disabled>Split down</DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Restore layout</DropdownMenuSubTrigger>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const menuShows = async () => {
  const body = within(document.body);
  await waitFor(() => expect(body.getByRole("menuitem", { name: "Default layout" })).toBeVisible());
};

/** A menu's items at a phone's width, under touch. */
export const MenuOnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  render: () => <OpenMenu />,
  play: menuShows,
});

/** A menu's items at a tablet's width, under touch. */
export const MenuOnATablet = meta.story({
  globals: { viewport: { value: "tablet" } },
  render: () => <OpenMenu />,
  play: menuShows,
});

/** A context menu's items, ticked and chosen ones too, at a phone's width under touch. */
export const ContextMenuOnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  render: () => (
    <ContextMenu>
      <ContextMenuTrigger className="flex h-24 w-60 items-center justify-center rounded-xl border">
        crossfade.ts
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem>Pin tab</ContextMenuItem>
        <ContextMenuCheckboxItem checked>Word wrap</ContextMenuCheckboxItem>
        <ContextMenuRadioGroup value="unified">
          <ContextMenuRadioItem value="unified">Unified</ContextMenuRadioItem>
          <ContextMenuRadioItem value="split">Side by side</ContextMenuRadioItem>
        </ContextMenuRadioGroup>
        <ContextMenuSub>
          <ContextMenuSubTrigger>Move to</ContextMenuSubTrigger>
        </ContextMenuSub>
      </ContextMenuContent>
    </ContextMenu>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByText("crossfade.ts") });
    const body = within(document.body);
    await expect(await body.findByRole("menuitem", { name: "Pin tab" })).toBeVisible();
  },
});

/** A dialog at a phone's width, under touch: its Close keeps clear of its title. */
export const DialogOnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  parameters: { layout: "fullscreen" },
  render: () => (
    <Dialog defaultOpen>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename the Project of this change</DialogTitle>
          <DialogDescription>The name shows in the sidebar.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Project name" defaultValue="loom" />
        <DialogFooter>
          <Button variant="outline">Cancel</Button>
          <Button>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: async () => {
    const dialog = await within(document.body).findByRole("dialog");
    const title = document.createRange();
    title.selectNodeContents(within(dialog).getByRole("heading"));
    const close = within(dialog).getByRole("button", { name: "Close" }).getBoundingClientRect();
    for (const line of title.getClientRects()) {
      await expect(line.right <= close.left || line.top >= close.bottom).toBe(true);
    }
  },
});

const undo = fn();

/** A toast's button at a phone's width, under touch. */
export const ToastOnAPhone = meta.story({
  globals: { viewport: { value: "phone" } },
  parameters: { layout: "fullscreen" },
  render: () => <Toaster />,
  play: async ({ userEvent }) => {
    undo.mockClear();
    toast("Moved to the Trash", {
      duration: Infinity,
      // Kept open, for its button to be measured and its picture taken.
      action: {
        label: "Undo",
        onClick: (event) => {
          event.preventDefault();
          undo();
        },
      },
    });
    const button = await within(document.body).findByRole("button", { name: "Undo" });
    await userEvent.click(button);
    await expect(undo).toHaveBeenCalledOnce();
    // Drawn as the kit's outline button, though Sonner makes it.
    const look = getComputedStyle(button);
    await expect(look.borderTopWidth).toBe("1px");
    await expect(look.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await expect(look.borderTopLeftRadius).toBe("8px");
  },
});
