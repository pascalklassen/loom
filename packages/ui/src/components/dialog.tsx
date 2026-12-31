import { t } from "@loom/language";
import * as React from "react";
import { cn } from "@loom/ui/lib/class-names";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useComposedRefs } from "radix-ui/internal";

import { Button } from "@loom/ui/components/button";
import { Dims } from "@loom/ui/components/dims";
import { Leaving, OpenContext } from "@loom/ui/components/leaving";
import { XIcon } from "lucide-react";

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return (
    <OpenContext value={props.open}>
      <DialogPrimitive.Root data-slot="dialog" {...props} />
    </OpenContext>
  );
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ref,
  ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Overlay>, "children">) {
  const own = React.useRef<HTMLDivElement>(null);
  return (
    <DialogPrimitive.Overlay
      ref={useComposedRefs(own, ref)}
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/10 duration-150 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0",
        className,
      )}
      {...props}
    >
      <Dims of={own} />
      <Leaving of={own} />
    </DialogPrimitive.Overlay>
  );
}

function DialogContent({
  className,
  children,
  ref,
  showCloseButton = true,
  variant = "default",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  /**
   * `picture` is a picture shown large (apps/web/src/attachments/shown-large.tsx): as
   * wide as the picture, and on a phone with hardly an edge around it.
   */
  variant?: "default" | "picture";
}) {
  const own = React.useRef<HTMLDivElement>(null);
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={useComposedRefs(own, ref)}
        data-slot="dialog-content"
        // Centred by its margins, not by translating half its size: a dialog
        // an odd number of pixels tall would land on half a pixel, and its
        // lines, such as the footer's, would blur across two.
        className={cn(
          "fixed inset-0 z-50 m-auto grid h-fit w-full max-w-[calc(100%-2rem)] gap-4 rounded-xl bg-popover p-4 text-row text-popover-foreground shadow-float duration-150 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95",
          variant === "picture" &&
            "w-fit max-w-[calc(100vw-0.5rem)] p-1 sm:max-w-[calc(100vw-2rem)] sm:p-4",
          className,
        )}
        {...props}
      >
        <Leaving of={own} to={{ transform: "scale(0.95)" }} />
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            <Button
              variant="ghost"
              className="absolute top-2 right-2 touch:top-1 touch:right-1"
              size="icon-sm"
            >
              <XIcon />
              <span className="sr-only">{t("common.close")}</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      // A thumb-sized Close reaches further into the title's line: room for it.
      className={cn("flex flex-col gap-2 touch:pr-9", className)}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        // The dialog's own surface, as in both themes: muted is the popover's
        // colour in dark, so a muted fill showed in light only. Opaque, so a
        // footer kept in view on a phone hides what scrolls under it.
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-popover p-4 sm:flex-row sm:justify-end",
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">{t("common.close")}</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-base leading-tight font-medium", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-row text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
