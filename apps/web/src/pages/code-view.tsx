// A block of code as the editor draws it: its language, which a click changes where
// the text can be typed in, and Copy at the top right, and its lines under them,
// which scroll sideways by themselves.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import {
  NodeViewContent,
  NodeViewWrapper,
  useEditorState,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { Check, ChevronDown } from "lucide-react";
import { notText } from "../find/drawn-text.ts";
import { copyText } from "../shell/copy-text.ts";
import { languageName, languageOf, languages } from "./code-languages.ts";

export function CodeView({ editor, node, updateAttributes }: ReactNodeViewProps) {
  const named = node.attrs["language"] as string | null;
  const editable = useEditorState({ editor, selector: (state) => state.editor.isEditable });
  const now = languageOf(named)?.id ?? named;
  return (
    <NodeViewWrapper>
      <div contentEditable={false} className="flex justify-end gap-1 p-1 text-muted-foreground">
        {editable ? (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="xs"
                aria-label={t("pages.code.language", { name: languageName(named) })}
              >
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
              {[{ id: null, name: t("code.plainText") }, ...languages].map(({ id, name }) => (
                <DropdownMenuItem key={name} onSelect={() => updateAttributes({ language: id })}>
                  {name}
                  {id === now && <Check aria-label={t("shell.now")} className="ml-auto" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span
            {...notText}
            className="flex h-6 items-center px-2 text-xs font-medium touch:min-h-11 touch:px-2.5"
          >
            {languageName(named)}
          </span>
        )}
        <Button variant="ghost" size="xs" onClick={() => copyText(node.textContent, "code")}>
          {t("common.copy")}
        </Button>
      </div>
      {/* Its end is reached with the caret, as the text around it is. */}
      <pre contentEditable="inherit" suppressContentEditableWarning spellCheck={false}>
        <NodeViewContent<"code"> as="code" style={{ whiteSpace: "inherit" }} />
      </pre>
    </NodeViewWrapper>
  );
}
