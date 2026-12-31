import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@loom/ui/lib/class-names";
import { Slot } from "radix-ui";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-row font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 touch:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline:
          "border-input hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground",
        // One the person put there: a Button of a row (apps/web/src/databases/values/
        // button-value.tsx) and a New row button in a Page (apps/web/src/pages/new-row-block.tsx).
        // In the Theme's button colour, and paler than New, which stands near them.
        own: "bg-primary-pale text-primary-pale-foreground hover:bg-primary-pale-hover aria-expanded:bg-primary-pale-hover",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        // Over a picture in a Page (apps/web/src/pages/picture-view.tsx), whose colours
        // are any: always opaque. Under touch less of it is filled than takes the thumb.
        "on-picture":
          "bg-popover text-popover-foreground hover:bg-[color-mix(in_srgb,var(--popover-foreground)_8%,var(--popover))] touch:rounded-2xl touch:border-8 touch:focus-visible:border-transparent",
        ghost:
          "hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/15 focus-visible:border-destructive/40 focus-visible:ring-destructive/20",
        link: "text-link underline-offset-4 hover:underline",
        // Pressed while what it stands for is on: a diff's "Side by side", a
        // Markdown file's "Source" (apps/web/src/files, apps/web/src/git). Never pressed, "Open"
        // at the end of a row's title (apps/web/src/databases/row-link.tsx), quieter than that.
        toggle:
          "text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-pressed:text-foreground",
        // A few choices side by side, the picked one pressed: Settings' Appearance
        // and branch prefix (apps/web/src/settings). Alone, Ask Claude while its chat
        // shows (apps/web/src/workbench/code-actions.tsx). A menu under Search's box,
        // pressed while it narrows (apps/web/src/palette/narrow-search.tsx).
        choice:
          "hover:bg-accent hover:text-accent-foreground aria-pressed:bg-chosen aria-pressed:text-chosen-foreground",
        // New Workspace's Create From tabs (apps/web/src/workspaces/create-from.tsx),
        // and those of the panel for icons (apps/web/src/pages/icon-panel.tsx), with
        // role="tab": the selected one is marked by a line underneath.
        tab: "text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-selected:text-strong aria-selected:shadow-mark-below",
        // The Views over a Database's rows (apps/web/src/databases/view-pills.tsx), with
        // role="tab" too: the one that shows is filled. A board's columns, where one shows
        // at a time, are pressed (one-column.tsx there), and have a line around them while a
        // drop would go there.
        pill: "rounded-full text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-selected:bg-chosen aria-selected:text-chosen-foreground aria-pressed:bg-chosen aria-pressed:text-chosen-foreground data-over:text-chosen-foreground data-over:inset-ring-2 data-over:inset-ring-strong",
        // Files, Changes and Search over Code's right sidebar
        // (apps/web/src/workbench/side-sections.tsx): the one that shows is filled.
        section:
          "text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-pressed:bg-chosen aria-pressed:text-chosen-foreground",
        // Claude writes on the Page that shows, over it in the top bar
        // (apps/web/src/pages/claude-is-editing.tsx).
        working:
          "bg-working text-working-foreground hover:bg-[color-mix(in_oklch,var(--working),var(--working-foreground)_8%)]",
        // A Button of a row whose row holds all that it sets (apps/web/src/databases/values/
        // button-value.tsx): a press does nothing.
        done: "cursor-default text-muted-foreground active:not-aria-[haspopup]:translate-y-0",
        // The branch in Code's status line (apps/web/src/workbench/status-bar.tsx).
        status: "text-2xs font-normal hover:bg-accent hover:text-accent-foreground",
        // When a Workspace landed and as what, on its line in a Page, which folds open
        // under it (apps/web/src/pages/workspace-result.tsx).
        fold: "font-normal text-muted-foreground tabular-nums hover:bg-accent hover:text-accent-foreground aria-expanded:text-foreground",
        // On the edge of a table in a Page, to move a row or column (apps/web/src/pages/
        // table-grips.tsx): opaque, as the edge goes on under it.
        "table-grip":
          "rounded-sm border-border bg-popover text-muted-foreground hover:bg-[color-mix(in_srgb,var(--popover-foreground)_8%,var(--popover))] active:not-aria-[haspopup]:translate-y-[-50%]",
      },
      // Dense under a mouse, by the theme's density. On a touch screen each is a thumb's 44 px, with the
      // room, the icon and (but for `xs`) the type that fit it.
      size: {
        default:
          "h-control gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 touch:px-3.5",
        xs: "h-6 gap-1 px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 touch:px-2.5 [&_svg:not([class*='size-'])]:size-3 touch:[&_svg:not([class*='size-'])]:size-4",
        // A shortcut on it keeps 3 px of the button above and below, also in a compact theme.
        sm: "h-control-sm gap-1 px-2.5 text-xs *:data-[slot=kbd]:max-h-[calc(100%-6px)] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 touch:px-3.5 touch:text-row [&_svg:not([class*='size-'])]:size-3.5 touch:[&_svg:not([class*='size-'])]:size-4",
        // The quick days over a calendar (apps/web/src/databases/values/date-value.tsx):
        // four stand in one line of a narrow panel, in equal parts for a thumb.
        share: "h-control-sm px-2 text-xs touch:flex-1 touch:px-0 touch:text-row",
        // What a quick note becomes (apps/web/src/quick-note/quick-note-box.tsx): three stand
        // between the clip and Save on a phone. What Search is narrowed to
        // (apps/web/src/palette/narrow-search.tsx): three menus share a phone's line.
        kind: "h-control-sm px-2.5 text-xs touch:text-row",
        lg: "h-control-lg gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 touch:px-3.5",
        pill: "h-control-pill gap-1.5 px-3 text-xs touch:px-4 touch:text-row",
        // The message box's Send and Stop (apps/web/src/chats/composer.tsx): round.
        send: "size-control rounded-full touch:size-11",
        icon: "size-control touch:min-w-11",
        "icon-xs":
          "size-6 touch:min-w-11 [&_svg:not([class*='size-'])]:size-3 touch:[&_svg:not([class*='size-'])]:size-4",
        // The six dots something is dragged by (drag-handle.tsx).
        grip: "h-6 w-4.5 rounded-md",
        "icon-sm": "size-control-sm touch:min-w-11",
        "icon-lg": "size-control-lg touch:min-w-11",
        // New over a Database's rows and the arrow beside it (apps/web/src/databases/
        // new-row-button.tsx): the two halves of one button. Neither has the clear border there
        // that would part them; a short line in the arrow's half says there are two. A press moves neither.
        "sm-split":
          "relative h-control-sm rounded-r-none border-r-0 px-2.5 text-xs focus-visible:z-10 active:not-aria-[haspopup]:translate-y-0 touch:px-3.5 touch:text-row",
        "icon-split":
          "relative h-control-sm w-6 rounded-l-none border-l-0 before:absolute before:inset-y-1.5 before:left-0 before:w-px before:bg-current before:opacity-30 before:content-[''] focus-visible:z-10 touch:min-w-11 [&_svg:not([class*='size-'])]:size-3.5 touch:[&_svg:not([class*='size-'])]:size-4",
        // An emoji or an icon to pick (apps/web/src/pages/icon-panel.tsx): it fills its place in the grid.
        emoji: "h-9 w-full text-section [&_svg:not([class*='size-'])]:size-5",
        // A gradient to pick for a Page's cover (apps/web/src/pages/cover-panel.tsx): the chosen
        // fill is a frame around it.
        swatch: "h-11 w-full p-1",
        // A photo to pick for one (apps/web/src/photos/photo-search.tsx): as wide as a cover is.
        photo: "aspect-3/2 h-auto w-full p-1",
        // A row of what opens in place of a phone's keyboard (apps/web/src/pages/phone-bar.tsx).
        "panel-row":
          "min-h-12 w-full justify-start gap-2.5 px-3 text-left font-normal whitespace-normal touch:min-h-12",
        // The same grip: as narrow as the room beside a cell's words.
        "table-grip": "h-5 w-2.5 touch:min-h-5 [&_svg:not([class*='size-'])]:size-3",
        // A Page's icon over its title (apps/web/src/pages/page-head-icon.tsx).
        "page-icon":
          "size-15 text-page-icon text-muted-foreground [&_svg]:stroke-1 [&_svg:not([class*='size-'])]:size-11",
      },
    },
    compoundVariants: [
      // Its words are a caption, like those of the lines beside it, whatever its size. On a
      // phone they stand close under the line's title, and the rest of a thumb's height below.
      {
        variant: "fold",
        className: "text-2xs touch:text-2xs max-sm:touch:items-start max-sm:touch:pt-1",
      },
    ],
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
