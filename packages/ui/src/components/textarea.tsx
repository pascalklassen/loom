import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@loom/ui/lib/class-names";

const textareaVariants = cva(
  "flex field-sizing-content min-h-16 w-full border border-input bg-transparent text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
  {
    variants: {
      variant: {
        default: "rounded-lg px-2.5 py-2 md:text-row",
        // The message box (apps/web/src/chats/composer.tsx): rounder than any
        // other field, and in the type of the chat above it.
        message: "rounded-2xl px-3.5 py-2.5 md:text-chat",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Textarea({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"textarea"> & VariantProps<typeof textareaVariants>) {
  return (
    <textarea
      data-slot="textarea"
      data-variant={variant}
      className={cn(textareaVariants({ variant, className }))}
      {...props}
    />
  );
}

export { Textarea };
