// The one column a chat is read in: its title, its Transcript, its cards and its
// message box, 43rem wide between its gutters.

import { cn } from "@loom/ui/lib/class-names";
import type { ComponentProps } from "react";

export function ChatColumn({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("mx-auto w-full max-w-184 shrink-0 px-4 sm:px-6", className)} {...props} />
  );
}
