import * as React from "react";
import { Dialog as DrawerPrimitive } from "radix-ui";
import { DialogOverlay } from "@loom/ui/components/dialog";
import { Leaving, OpenContext } from "@loom/ui/components/leaving";
import { cn } from "@loom/ui/lib/class-names";

/** A side of the window that slides in over the page: a modal, shut by Esc or a press beside it. */
function Drawer(props: React.ComponentProps<typeof DrawerPrimitive.Root>) {
  return (
    <OpenContext value={props.open}>
      <DrawerPrimitive.Root data-slot="drawer" {...props} />
    </OpenContext>
  );
}

function DrawerContent({
  label,
  className,
  children,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content> & {
  /** What the drawer is, for a screen reader. */
  label: string;
  /** Layout classes only. */
  className?: string;
}) {
  // What opened it. The primitive knows only a trigger of its own.
  const opener = React.useRef<Element | null>(null);
  const content = React.useRef<HTMLDivElement>(null);
  return (
    <DrawerPrimitive.Portal>
      <DialogOverlay />
      <DrawerPrimitive.Content
        ref={content}
        data-slot="drawer-content"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          opener.current = document.activeElement;
          // On the drawer itself: its first control isn't what it was opened for.
          event.preventDefault();
          content.current?.focus();
        }}
        onCloseAutoFocus={() => {
          // The focus goes back, unless what the drawer led to has taken it.
          if (document.activeElement !== document.body) return;
          if (opener.current instanceof HTMLElement) opener.current.focus();
        }}
        // As wide as a phone leaves room to press beside it.
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[min(19rem,86vw)] flex-col bg-sidebar text-sidebar-foreground shadow-float duration-150 outline-none data-open:animate-in data-open:slide-in-from-left",
          className,
        )}
        {...props}
      >
        <DrawerPrimitive.Title className="sr-only">{label}</DrawerPrimitive.Title>
        {children}
        <Leaving of={content} to={{ transform: "translateX(-100%)" }} />
      </DrawerPrimitive.Content>
    </DrawerPrimitive.Portal>
  );
}

export { Drawer, DrawerContent };
