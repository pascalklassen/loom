// A picture shown large, over everything else, once what stands for it is clicked: in a
// Page and in a chat's message.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@loom/ui/components/dialog";
import { X } from "lucide-react";
import type { ReactElement } from "react";

export function ShownLarge({
  name,
  caption = "",
  large,
  children,
}: {
  name: string;
  caption?: string;
  /** Its `<img>`, with the class `picture-large` (page.css). */
  large: ReactElement;
  /** The button that shows it. */
  children: ReactElement;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent variant="picture" showCloseButton={false}>
        <DialogTitle className="sr-only">{name}</DialogTitle>
        <div className="relative w-fit">
          {large}
          <DialogClose asChild>
            <Button
              variant="on-picture"
              size="icon-sm"
              aria-label={t("common.close")}
              className="absolute top-1 right-1 touch:top-0 touch:right-0"
            >
              <X />
            </Button>
          </DialogClose>
        </div>
        <DialogDescription className={caption ? "max-sm:mx-2 max-sm:mb-2" : "sr-only"}>
          {caption || t("attachments.pictureLarge")}
        </DialogDescription>
      </DialogContent>
    </Dialog>
  );
}
