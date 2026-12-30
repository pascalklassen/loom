import * as React from "react";
import { cn } from "@loom/ui/lib/class-names";

/**
 * The chat's message box (apps/web/src/chats/composer.tsx): what the message
 * brings along, its field, and the bar with what sends it. A quick note has the same
 * (apps/web/src/quick-note/quick-note-box.tsx), around a Textarea. The box is the
 * field's outline, so its line darkens while the person writes, and shows a drop it would take.
 */
function MessageBox({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-box"
      className={cn(
        "flex flex-col rounded-2xl bg-popover text-popover-foreground shadow-card outline-1 outline-transparent transition-shadow has-[[role=textbox]:focus]:outline-input has-[textarea:focus]:outline-input data-dropping:outline-3 data-dropping:outline-strong",
        className,
      )}
      {...props}
    />
  );
}

/**
 * The box's field, around the editor that is its `textbox`: as tall as its words, up to
 * a dozen lines or so, in the type of the chat above it. The placeholder shows while
 * one is given.
 */
function MessageBoxField({
  placeholder,
  children,
}: {
  placeholder?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div
      data-slot="message-box-field"
      className="grid grid-cols-1 text-base *:col-start-1 *:row-start-1 computer:text-chat [&_[role=textbox]]:max-h-48 [&_[role=textbox]]:min-h-11 [&_[role=textbox]]:overflow-y-auto [&_[role=textbox]]:px-4 [&_[role=textbox]]:pt-3 [&_[role=textbox]]:pb-1.5 [&_[role=textbox]]:wrap-anywhere [&_[role=textbox]]:whitespace-pre-wrap [&_[role=textbox]]:outline-none"
    >
      {placeholder !== undefined && (
        <span
          aria-hidden
          className="pointer-events-none px-4 pt-3 pb-1.5 text-muted-foreground select-none"
        >
          {placeholder}
        </span>
      )}
      {children}
    </div>
  );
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

/**
 * In the bar, the menus for how the message is worked on. In a narrow box they take a
 * second line rather than lose their words; one can show a shorter one there, by the
 * container's name (`@max-sm/choices:`).
 */
function MessageBoxChoices({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="message-box-choices"
      className={cn(
        "@container/choices flex min-w-0 flex-1 flex-wrap items-center gap-1",
        className,
      )}
      {...props}
    />
  );
}

export { MessageBox, MessageBoxBar, MessageBoxChoices, MessageBoxField };
