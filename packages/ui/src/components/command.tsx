import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Command as CommandPrimitive } from "cmdk";
import { cn } from "@loom/ui/lib/class-names";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { InputGroup, InputGroupAddon } from "@loom/ui/components/input-group";
import { SearchIcon, CheckIcon } from "lucide-react";

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "flex size-full flex-col overflow-hidden rounded-xl! bg-popover p-1 text-popover-foreground",
        className,
      )}
      {...props}
    />
  );
}

function CommandDialog({
  title = "Command Palette",
  description = "Search for a command to run...",
  children,
  className,
  showCloseButton = false,
  onCloseAutoFocus,
  phone = "floats",
  ...props
}: React.ComponentProps<typeof Dialog> & {
  title?: string;
  description?: string;
  className?: string;
  showCloseButton?: boolean;
  /**
   * "fills" is for Search (apps/web/src/palette/command-palette.tsx), which takes a
   * phone's whole screen. It needs a way out of its own there.
   */
  phone?: "floats" | "fills";
  /** Called once it has closed, before focus goes back where it was. */
  onCloseAutoFocus?: React.ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
}) {
  return (
    <Dialog {...props}>
      <DialogContent
        className={cn(
          "top-1/3 bottom-auto overflow-hidden rounded-xl! p-0",
          // As high as the keyboard leaves it.
          phone === "fills" &&
            "max-md:top-0 max-md:m-0 max-md:h-dvh max-md:max-w-none max-md:rounded-none! max-md:shadow-none max-md:*:data-[slot=command]:rounded-none!",
          className,
        )}
        showCloseButton={showCloseButton}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {/* In what opens: a closed one leaves no heading behind on the page. */}
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div data-slot="command-input-wrapper" className="p-1 pb-0">
      <InputGroup>
        <CommandPrimitive.Input
          data-slot="command-input"
          className={cn(
            "w-full text-row outline-hidden disabled:cursor-not-allowed disabled:opacity-50 touch:min-h-11",
            className,
          )}
          {...props}
        />
        <InputGroupAddon>
          <SearchIcon className="size-4 shrink-0 opacity-50" />
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}

function CommandList({
  className,
  scrolls = true,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List> & {
  /**
   * Off for New Workspace's Create From (apps/web/src/workspaces/create-from.tsx), where
   * the list stands with a note in something that scrolls.
   */
  scrolls?: boolean;
}) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={cn(
        "outline-none",
        // Up to the Command's edge, where its scrollbar has its room.
        scrolls && "-mr-1 max-h-96 scroll-room-1 scroll-py-1 overflow-x-hidden overflow-y-auto",
        className,
      )}
      {...props}
    />
  );
}

function CommandEmpty({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn("py-6 text-center text-row", className)}
      {...props}
    />
  );
}

const commandGroupVariants = cva(
  "overflow-hidden text-foreground **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground",
  {
    variants: {
      variant: {
        default: "p-1 **:[[cmdk-group-heading]]:py-1.5",
        // New Workspace's Create From results (apps/web/src/workspaces/create-from.tsx):
        // no padding, and a heading as tall as an item (32 px, a thumb's 44 under touch), so a list of a
        // fixed height ends on a whole row.
        rows: "p-0 **:[[cmdk-group-heading]]:flex **:[[cmdk-group-heading]]:h-8 **:[[cmdk-group-heading]]:items-center touch:**:[[cmdk-group-heading]]:h-11",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function CommandGroup({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group> &
  VariantProps<typeof commandGroupVariants>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      data-variant={variant}
      className={cn(commandGroupVariants({ variant, className }))}
      {...props}
    />
  );
}

function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      className={cn("-mx-1 h-px bg-border", className)}
      {...props}
    />
  );
}

function CommandItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        "group/command-item relative flex min-h-control items-center gap-2 rounded-lg px-2 py-1 text-row outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-[selected=true]:chosen-row touch:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[selected=true]:*:[svg]:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
      <CheckIcon className="ml-auto opacity-0 group-has-data-[slot=command-shortcut]/command-item:hidden group-data-[checked=true]/command-item:opacity-100" />
    </CommandPrimitive.Item>
  );
}

function CommandShortcut({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        "ml-auto text-xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
};
