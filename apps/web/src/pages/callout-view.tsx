// A callout as the editor draws it: its icon, which a click changes, beside its lines.

import { Button } from "@loom/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@loom/ui/components/popover";
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { useState } from "react";
import { EmojiPanel } from "./emoji-panel.tsx";

export function CalloutView({ editor, node, updateAttributes }: ReactNodeViewProps) {
  const [open, setOpen] = useState(false);
  return (
    <NodeViewWrapper className="flex gap-1">
      <div contentEditable={false} className="callout-icon">
        <Popover open={open} onOpenChange={(opens) => setOpen(opens && editor.isEditable)}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Change the callout's icon">
              <span aria-hidden className="text-document">
                {node.attrs["icon"] as string}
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
              onPick={(icon) => {
                updateAttributes({ icon });
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      </div>
      <NodeViewContent className="min-w-0 flex-1" />
    </NodeViewWrapper>
  );
}
