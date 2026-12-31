// A callout as the editor draws it: its icon, which a click changes where the text
// can be typed in, beside its lines.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Popover, PopoverTrigger } from "@loom/ui/components/popover";
import {
  NodeViewContent,
  NodeViewWrapper,
  useEditorState,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { useState } from "react";
import { notText } from "../find/drawn-text.ts";
import { IconPanel } from "./icon-panel.tsx";
import { PickedIcon } from "./page-icon.tsx";

export function CalloutView({ editor, node, updateAttributes }: ReactNodeViewProps) {
  const [open, setOpen] = useState(false);
  const editable = useEditorState({ editor, selector: (now) => now.editor.isEditable });
  const icon = node.attrs["icon"] as string;
  return (
    <NodeViewWrapper className="flex gap-1">
      <div contentEditable={false} className="callout-icon">
        {editable ? (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("pages.icons.ofCallout")}>
                <span aria-hidden className="text-document">
                  <PickedIcon icon={icon} className="size-5" />
                </span>
              </Button>
            </PopoverTrigger>
            <IconPanel
              icon={icon}
              onPick={(picked, goesOn) => {
                updateAttributes({ icon: picked });
                if (!goesOn) setOpen(false);
              }}
              onClosed={() => editor.view.focus()}
            />
          </Popover>
        ) : (
          <span
            {...notText}
            className="grid size-7 place-items-center text-document touch:min-w-11"
          >
            <PickedIcon icon={icon} className="size-5" />
          </span>
        )}
      </div>
      <NodeViewContent className="min-w-0 flex-1" />
    </NodeViewWrapper>
  );
}
