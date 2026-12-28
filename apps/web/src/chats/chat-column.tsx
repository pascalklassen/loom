// The one column a chat is read in: its title, its Transcript, its cards and its
// message box, 43rem wide between its gutters. Beside a page, where there is less
// room, the gutters are as narrow as on a phone.

import { cn } from "@loom/ui/lib/class-names";
import type { ComponentProps } from "react";

export function ChatColumn({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "mx-auto w-full max-w-184 shrink-0 px-4 sm:px-6 in-data-side-place:sm:px-4",
        className,
      )}
      {...props}
    />
  );
}
