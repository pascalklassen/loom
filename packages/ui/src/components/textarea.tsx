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
        // What a landed Workspace changed, on its line in a Page
        // (apps/web/src/pages/workspace-result.tsx). Under the pointer
        // a fill says that it can be typed in, and the ring where the person is.
        result:
          "min-h-0 resize-none rounded-lg border-0 px-2 py-1 hover:bg-accent focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-ring computer:text-row touch:min-h-11 touch:py-2.5",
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

/** The letters over each other: the field, and under it the same ones with their mark. */
const letters =
  "col-start-1 row-start-1 min-h-0 px-2.5 py-2 font-mono wrap-anywhere whitespace-pre-wrap md:text-row";

/**
 * A line of code, a Formula (apps/web/src/databases/formula-field.tsx), that grows with
 * its words and can have some of its letters underlined as wrong.
 */
function MarkedTextarea({
  marked,
  value,
  className,
  ...props
}: Omit<React.ComponentProps<"textarea">, "value"> & {
  value: string;
  /** From the letter at `from` up to the one at `to`. Without any it is the place at `from`. */
  marked?: { from: number; to: number } | undefined;
}) {
  const to = marked && Math.max(marked.to, marked.from + 1);
  return (
    <div className={cn("grid", className)}>
      <div
        aria-hidden
        className={cn(letters, "border border-transparent text-base text-transparent")}
      >
        {marked ? (
          <>
            {value.slice(0, marked.from)}
            <mark className="bg-transparent text-transparent underline decoration-destructive decoration-wavy underline-offset-4">
              {value.slice(marked.from, to) || "\u00a0"}
            </mark>
            {value.slice(to)}
          </>
        ) : (
          value
        )}
      </div>
      <Textarea
        {...props}
        value={value}
        rows={1}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        className={cn(letters, "resize-none overflow-hidden touch:min-h-11")}
      />
    </div>
  );
}

export { MarkedTextarea, Textarea };
