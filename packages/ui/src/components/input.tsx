import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@loom/ui/lib/class-names";

const inputVariants = cva(
  "h-control w-full min-w-0 rounded-lg border border-field-line bg-field px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-row file:font-medium file:text-foreground placeholder:text-muted-foreground focus:border-field-focus disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 computer:text-row touch:min-h-11",
  {
    variants: {
      variant: {
        default: "",
        // New Workspace's branch field (apps/web/src/workspaces/new-workspace-dialog.tsx):
        // a branch name is set in mono, as branch names are everywhere.
        branch: "font-mono",
        // A folder: a repository's (apps/web/src/projects/repository-folder.tsx) and the
        // backups' (apps/web/src/backups/backups-section.tsx). A path is mono too.
        path: "font-mono",
        // The first Project's name (apps/web/src/projects/new-project-form.tsx),
        // the one thing an empty Loom asks.
        large: "h-11 px-3.5 computer:text-base",
        // As tall as the small buttons beside it: a quick note's answers
        // (apps/web/src/quick-note/row-fields.tsx), and a number that a View's filter or a
        // rule compares with, or words it looks for (apps/web/src/databases/number-asked.tsx
        // and words-asked.tsx).
        small: "h-control-sm",
        // One of a list of names, changed where it stands: the values of a Choice or a
        // Status in its panel (apps/web/src/databases/property-options.tsx). Its edge
        // shows once a pointer or the caret is on it.
        listed: "border-transparent bg-transparent px-2 hover:border-field-line",
        // A row's value or title, typed where it stands in a table, a list or on the
        // row's page (apps/web/src/databases): it lies on the row it covers.
        inPlace: "h-7.5 bg-popover px-2 shadow-float",
        // The same for a number (values/typed-value.tsx), which stays where it stood:
        // at its column's end in a table.
        numberInPlace: "h-7.5 bg-popover px-2 tabular-nums shadow-float in-[td]:text-end",
        // A time in a narrow panel, a reminder's or a Date's (apps/web/src/databases/
        // typed-field.tsx): typed, without the browser's own clock.
        time: "w-auto shrink-0 px-2 tabular-nums [&::-webkit-calendar-picker-indicator]:hidden",
        // A color of the person's own for a Page (apps/web/src/pages/style-panel.tsx): a
        // swatch stands for it, and opens the picker that it has.
        unseen: "sr-only touch:min-h-0",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Input({
  className,
  type,
  variant = "default",
  ...props
}: React.ComponentProps<"input"> & VariantProps<typeof inputVariants>) {
  return (
    <input
      type={type}
      data-slot="input"
      data-variant={variant}
      className={cn(inputVariants({ variant, className }))}
      {...props}
    />
  );
}

export { Input, inputVariants };
