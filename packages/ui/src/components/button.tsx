import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@loom/ui/lib/class-names";
import { Slot } from "radix-ui";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-row font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/80",
        outline:
          "border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/10 dark:hover:bg-destructive/15 dark:focus-visible:ring-destructive/40",
        link: "text-link underline-offset-4 hover:underline",
        // The workbench's top bar (apps/web/src/workbench/top-bar.tsx): the palette
        // button, drawn as a search field.
        search:
          "justify-start border-input bg-background font-normal text-muted-foreground hover:bg-accent hover:text-accent-foreground",
        // The workbench's toggles, pressed while what they show shows: the top
        // bar's area toggles (apps/web/src/workbench/top-bar.tsx) and the Agent
        // panel's Threads (apps/web/src/workbench/agent-panel.tsx).
        toggle:
          "text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-pressed:text-foreground",
        // New Workspace's Create From tabs (apps/web/src/workspaces/create-from.tsx),
        // with role="tab": the selected one is marked by a line underneath.
        tab: "text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-selected:text-strong aria-selected:shadow-[inset_0_-2px_0_var(--ring)]",
        // The phone's panel switcher (apps/web/src/workbench/phone-workbench.tsx):
        // icon over label; the panel showing is marked by a line on top.
        switcher:
          "flex-col text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-[current=true]:text-strong aria-[current=true]:shadow-[inset_0_2px_0_var(--ring)]",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        // The Waiting card's answers (apps/web/src/chats/waiting-card.tsx): `sm`
        // under a mouse, a thumb's size on a touch screen.
        answer:
          "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] pointer-coarse:h-11 pointer-coarse:px-4 pointer-coarse:text-sm [&_svg:not([class*='size-'])]:size-3.5",
        // The phone's panel switcher: a thumb's height under a mouse too.
        switcher:
          "h-14 min-w-0 gap-1 rounded-none px-1 text-2xs font-normal [&_svg:not([class*='size-'])]:size-5",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
        // The top bar's icon buttons and the phone's Tab menu
        // (apps/web/src/workbench/top-bar.tsx, phone-workbench.tsx): `icon-sm`
        // under a mouse, a thumb's size on a touch screen.
        "icon-thumb":
          "size-7 rounded-[min(var(--radius-md),12px)] pointer-coarse:size-11 in-data-[slot=button-group]:rounded-lg",
        // The workspace tree's row buttons (apps/web/src/workbench/workspace-tree.tsx):
        // `icon-xs` under a mouse, a thumb's size on a touch screen.
        "icon-xs-thumb":
          "size-6 rounded-[min(var(--radius-md),10px)] pointer-coarse:size-11 [&_svg:not([class*='size-'])]:size-3 pointer-coarse:[&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
