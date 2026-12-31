// "…" at the corner of a picture or a file: its menu under touch, where the grip isn't,
// and from the keyboard, which reaches it with Tab.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import type { Editor } from "@tiptap/react";
import { Ellipsis } from "lucide-react";
import { closeMenu, goesOn, grip } from "./block-editing.ts";
import { BlockMenuItems } from "./block-menu.tsx";

export function AttachmentCorner({
  editor,
  at,
  name,
  variant,
  open,
}: {
  editor: Editor;
  /** Where its block is now. */
  at: () => number | undefined;
  name: string;
  variant: "on-picture" | "ghost";
  open: boolean;
}) {
  const { view } = editor;
  return (
    <DropdownMenu
      modal={false}
      open={open}
      onOpenChange={(opens) => {
        const pos = at();
        if (!opens) closeMenu(view);
        else if (pos !== undefined) grip(view, { at: pos, by: "corner" });
      }}
    >
      <div className="attachment-corner">
        <DropdownMenuTrigger asChild>
          <Button variant={variant} size="icon-sm" aria-label={t("shell.moreFor", { title: name })}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
      </div>
      <DropdownMenuContent
        align="end"
        className="min-w-52"
        onCloseAutoFocus={(event) => {
          // The caption is being written now, or it is asked where the block goes.
          if (goesOn(view.state)) event.preventDefault();
        }}
      >
        <BlockMenuItems editor={editor} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
