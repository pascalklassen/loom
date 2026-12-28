// A callout as the editor draws it: its icon, which a click changes where the text
// can be typed in, beside its lines.

import { Button } from "@loom/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@loom/ui/components/popover";
import {
  NodeViewContent,
  NodeViewWrapper,
  useEditorState,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { useState } from "react";
import { notText } from "../find/drawn-text.ts";
import { EmojiPanel } from "./emoji-panel.tsx";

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
              <Button variant="ghost" size="icon-sm" aria-label="Change the callout's icon">
                <span aria-hidden className="text-document">
                  {icon}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              aria-label="Pick an icon"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                editor.view.focus();
              }}
            >
              <EmojiPanel
                onPick={(picked) => {
                  updateAttributes({ icon: picked });
                  setOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
        ) : (
          <span
            {...notText}
            className="grid size-7 place-items-center text-document touch:min-w-11"
          >
            {icon}
          </span>
        )}
      </div>
      <NodeViewContent className="min-w-0 flex-1" />
    </NodeViewWrapper>
  );
}
