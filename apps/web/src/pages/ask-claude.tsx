// "Ask Claude" where the person writes: on selected words, and on a Page without any.
// A block's menu has it too (block-menu.tsx), and the top bar (open-page.tsx).

import { Button } from "@loom/ui/components/button";
import { wordsOfAttachment, type TextRange } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { useEditorState, type Editor } from "@tiptap/react";
import { Sparkles } from "lucide-react";
import { use } from "react";
import { selectedWords } from "./link-editing.ts";
import { AskClaude } from "./page-chat.ts";

/**
 * Asks about this part of the text: its words go along, a line for each block and a link
 * to a Page, a picture or a file by its name. Null where no chat can be.
 */
export function useAskAbout(editor: Editor): ((part: TextRange | null) => void) | null {
  const ask = use(AskClaude);
  if (!ask) return null;
  return (part) =>
    ask(part ? editor.state.doc.textBetween(part.from, part.to, "\n", saysWithoutText) : "");
}

/** What has no text of its own: the editor names a link, and a picture and a file have names. */
const saysWithoutText = (node: Node): string =>
  node.type.spec.leafText?.(node) ?? wordsOfAttachment(node);

/** In the bar over selected words. */
export function AskAboutWords({ editor }: { editor: Editor }) {
  const askAbout = useAskAbout(editor);
  if (!askAbout) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      // From the keyboard the block's menu has it: the bar goes as the text loses the focus.
      tabIndex={-1}
      aria-label="Ask Claude about this"
      title="Ask Claude about this"
      onClick={() => askAbout(selectedWords(editor.state))}
    >
      <Sparkles />
      <span className="touch:hidden">Ask Claude</span>
    </Button>
  );
}

/** Under the first line of a Page without text, until its first letter. */
export function AskToWrite({ editor }: { editor: Editor }) {
  const ask = use(AskClaude);
  const empty = useEditorState({ editor, selector: (now) => now.editor.isEmpty });
  if (!ask || !empty) return null;
  return (
    <div className="absolute top-9 -left-2.5 touch:-left-4 sm:left-11.5 sm:touch:left-10">
      <Button variant="ghost" size="sm" onClick={() => ask()}>
        <Sparkles />
        Ask Claude to write it
      </Button>
    </div>
  );
}
