import * as React from "react";
import { Textarea } from "@loom/ui/components/textarea";
import { cn } from "@loom/ui/lib/class-names";

/**
 * The chat's message box (apps/web/src/chats/composer.tsx): what the message
 * brings along, its field, and the bar with what sends it. The box is the
 * field's outline, so it takes the focus ring, and shows a drop it would take.
 */
function MessageBox({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-box"
      className={cn(
        "flex flex-col rounded-2xl bg-popover text-popover-foreground shadow-card outline-3 outline-transparent transition-shadow has-[textarea:focus-visible]:outline-ring/50 data-dropping:outline-strong",
        className,
      )}
      {...props}
    />
  );
}

/** The box's field: as tall as its words, up to a dozen lines or so. */
function MessageBoxField({ className, ...props }: React.ComponentProps<typeof Textarea>) {
  return <Textarea variant="message" className={cn("max-h-48", className)} {...props} />;
}

/** The bar under the field: what goes with the message at its start, Send at its end. */
function MessageBoxBar({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-box-bar"
      className={cn("flex min-w-0 items-center gap-1 p-2 pt-0.5", className)}
      {...props}
    />
  );
}

export { MessageBox, MessageBoxBar, MessageBoxField };
