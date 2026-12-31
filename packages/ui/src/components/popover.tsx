// A small panel opened from a button, on Radix's Popover: what is in it can take
// the focus and be typed in, which a menu's items can't. Esc and a press beside it
// close it, and the focus goes back to the button. Loom uses it for the icon of a
// Page and of a callout (apps/web/src/pages/emoji-panel.tsx). One that is a sheet on
// a phone, or stands at something that isn't a button of its own, is a `Panel`.

import * as React from "react";
import { Leaving, OpenContext } from "@loom/ui/components/leaving";
import { cn } from "@loom/ui/lib/class-names";
import { Popover as PopoverPrimitive } from "radix-ui";
import { useComposedRefs } from "radix-ui/internal";

function Popover({ ...props }: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return (
    <OpenContext value={props.open}>
      <PopoverPrimitive.Root data-slot="popover" {...props} />
    </OpenContext>
  );
}

function PopoverTrigger({ ...props }: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

/** What it stands at, where that isn't its trigger: an element here, or one given by `virtualRef`. */
function PopoverAnchor({ ...props }: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />;
}

function PopoverContent({
  className,
  align = "start",
  sideOffset = 6,
  variant = "default",
  ref,
  children,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content> & {
  /** `list`: rows from edge to edge, that scroll. For the outline of a Page (pages/outline-lines.tsx). */
  variant?: "default" | "list";
}) {
  const own = React.useRef<HTMLDivElement>(null);
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        ref={useComposedRefs(own, ref)}
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        // Clear of the window's edges, on a phone too.
        collisionPadding={8}
        className={cn(
          "z-50 flex max-h-(--radix-popover-content-available-height) max-w-(--radix-popover-content-available-width) origin-(--radix-popover-content-transform-origin) flex-col rounded-xl bg-popover text-popover-foreground shadow-float outline-none duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95",
          variant === "list" ? "overflow-y-auto p-1" : "gap-2 overflow-hidden p-2.5",
          className,
        )}
        {...props}
      >
        <Leaving of={own} to={{ transform: "scale(0.95)" }} />
        {children}
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger };
