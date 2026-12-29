import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@loom/ui/lib/class-names";

const textareaVariants = cva(
  "flex field-sizing-content min-h-16 w-full border border-input bg-transparent text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
  {
    variants: {
      variant: {
        default: "rounded-lg px-2.5 py-2 computer:text-row",
        // A Page's title (apps/web/src/pages/page-title.tsx): the title itself, typed
        // where it stands. The caret says where the person is, so it takes no ring.
        title:
          "min-h-0 resize-none rounded-none border-0 p-0 font-page text-page-title text-strong focus-visible:ring-0 touch:min-h-11",
        // A picture's caption in a Page (apps/web/src/pages/picture-view.tsx), as
        // it stands there when it isn't typed.
        caption:
          "min-h-0 resize-none rounded-none border-0 p-0 text-muted-foreground focus-visible:ring-0 computer:text-row touch:min-h-11",
        // The words of a quick note (apps/web/src/quick-note/quick-note-box.tsx), in a
        // MessageBox, which is its outline and takes the ring.
        message:
          "max-h-60 min-h-24 resize-none rounded-none border-0 px-4 pt-3 pb-1.5 focus-visible:ring-0 computer:text-chat",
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
