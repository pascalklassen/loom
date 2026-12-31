// A block of code as the editor draws it: its language, which a click changes where
// the text can be typed in, and Copy at the top right, and its lines under them,
// which scroll sideways by themselves. Code in "mermaid" shows what it draws instead,
// and its lines too while the caret is in them.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { TextSelection } from "@tiptap/pm/state";
import {
  NodeViewContent,
  NodeViewWrapper,
  useEditorState,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import { notText } from "../find/drawn-text.ts";
import { copyText } from "../shell/copy-text.ts";
import { languageName, languageOf, languages } from "./code-languages.ts";
import { isDiagram, useCaretIn, useRoom } from "./diagram.ts";
import { useDrawing } from "./mermaid.ts";

/** The share of its size that a diagram keeps where it is narrow. */
const least = 0.75;

export function CodeView({
  editor,
  node,
  getPos,
  innerDecorations,
  updateAttributes,
}: ReactNodeViewProps) {
  const named = node.attrs["language"] as string | null;
  const editable = useEditorState({ editor, selector: (state) => state.editor.isEditable });
  const now = languageOf(named)?.id ?? named;

  const lines = useRef<HTMLPreElement>(null);
  const { isIn, open } = useCaretIn(editor, getPos);
  const { ref: place, room } = useRoom();
  // With what was removed still in it, it draws nothing that ever was.
  const isDrawn = isDiagram(node) && node.content.size > 0 && !hasChanges(innerDecorations);
  const drawing = useDrawing(isDrawn ? node.textContent : null, room);
  const picture = drawing && "svg" in drawing ? drawing : null;
  const isShut = picture !== null && !isIn;
  // Find is about to show what it found in the code.
  useEffect(() => {
    const code = lines.current!;
    code.addEventListener("beforematch", open);
    return () => code.removeEventListener("beforematch", open);
  }, [open]);

  const toCode = () => {
    const { state, view } = editor;
    const at = getPos();
    if (at === undefined) return;
    view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at + node.nodeSize - 1)));
    view.focus();
  };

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
          !isShut && (
            <span
              {...notText}
              className="flex h-6 items-center px-2 text-xs font-medium touch:min-h-11 touch:px-2.5"
            >
              {languageName(named)}
            </span>
          )
        )}
        {editable && isShut && (
          <Button variant="ghost" size="xs" onClick={toCode}>
            {t("common.edit")}
          </Button>
        )}
        <Button variant="ghost" size="xs" onClick={() => copyText(node.textContent, "code")}>
          {t("common.copy")}
        </Button>
      </div>
      {/* Its end is reached with the caret, as the text around it is. */}
      <pre
        ref={lines}
        contentEditable="inherit"
        suppressContentEditableWarning
        spellCheck={false}
        hidden={isShut}
        // It keeps its room until it is known whether it draws something.
        className={cn(isDrawn && !drawing && !isIn && "invisible")}
      >
        <NodeViewContent<"code"> as="code" style={{ whiteSpace: "inherit" }} />
      </pre>
      {isDrawn && (
        <div
          {...notText}
          ref={place}
          contentEditable={false}
          aria-busy={drawing === undefined || undefined}
          className={cn("diagram", editable && isShut && "cursor-pointer")}
          onClick={editable && isShut ? toCode : undefined}
        >
          {picture && (
            // Mermaid's own: it writes no script, and links are taken out (mermaid.ts).
            <div
              className="drawn"
              style={{ "--whole": `${picture.width}px`, "--least": least } as CSSProperties}
              // The arrow keys scroll it, where it does.
              tabIndex={room && picture.width * least > room.width ? 0 : undefined}
              dangerouslySetInnerHTML={{ __html: picture.svg }}
            />
          )}
          <p role="status" className="text-xs text-muted-foreground">
            {drawing && "wrongLine" in drawing && whatIsWrong(node.textContent, drawing.wrongLine)}
          </p>
        </div>
      )}
    </NodeViewWrapper>
  );
}

/** The lines have no numbers, so it says the one to look at. */
function whatIsWrong(code: string, wrongLine: number | null): string {
  const line = wrongLine === null ? "" : (code.split("\n")[wrongLine - 1] ?? "").trim();
  return line ? t("pages.diagram.wrongLine", { line }) : t("pages.diagram.wrong");
}

/** Whether some of the code was added or removed (marked-text.tsx). */
function hasChanges(marks: ReactNodeViewProps["innerDecorations"]): boolean {
  let has = false;
  marks.forEachSet((set) => {
    has ||= set.find(undefined, undefined, (spec) => spec["isChange"] === true).length > 0;
  });
  return has;
}
