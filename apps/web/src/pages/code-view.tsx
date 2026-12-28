// A block of code as the editor draws it: its language and Copy at the top right,
// and its lines under them, which scroll sideways by themselves.

import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { copyText } from "../shell/copy-text.ts";
import { languageName, languageOf, languages, plainText } from "./code-languages.ts";

export function CodeView({ editor, node, updateAttributes }: ReactNodeViewProps) {
  const named = node.attrs["language"] as string | null;
  const [open, setOpen] = useState(false);
  const now = languageOf(named)?.id ?? named;
  return (
    <NodeViewWrapper>
      <div contentEditable={false} className="flex justify-end gap-1 p-1 text-muted-foreground">
        <DropdownMenu
          modal={false}
          open={open}
          onOpenChange={(opens) => setOpen(opens && editor.isEditable)}
        >
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="xs" aria-label={`Language: ${languageName(named)}`}>
              {languageName(named)}
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              editor.view.focus();
            }}
          >
            {[{ id: null, name: plainText }, ...languages].map(({ id, name }) => (
              <DropdownMenuItem key={name} onSelect={() => updateAttributes({ language: id })}>
                {name}
                {id === now && <Check aria-label="Now" className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="xs" onClick={() => copyText(node.textContent, "Code")}>
          Copy
        </Button>
      </div>
      {/* Its end is reached with the caret, as the text around it is. */}
      <pre contentEditable="inherit" suppressContentEditableWarning spellCheck={false}>
        <NodeViewContent<"code"> as="code" style={{ whiteSpace: "inherit" }} />
      </pre>
    </NodeViewWrapper>
  );
}
