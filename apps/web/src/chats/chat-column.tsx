// The one column a chat is read in: its title, its Transcript, its cards and its
// message box. On a page of its own it has all the room there is, or 43rem between its
// gutters, as the person picked (`chat-width.ts`). Beside a page it has at most those
// 43rem, and gutters as narrow as on a phone.

import { cn } from "@loom/ui/lib/class-names";
import type { ComponentProps } from "react";
import { useChatWidth } from "./chat-width.ts";

export function ChatColumn({ className, ...props }: ComponentProps<"div">) {
  const full = useChatWidth((state) => state.full);
  return (
    <div
      className={cn(
        "mx-auto w-full shrink-0 px-4 sm:px-6 in-data-side-place:max-w-184 in-data-side-place:sm:px-4",
        !full && "max-w-184",
        className,
      )}
      {...props}
    />
  );
}
