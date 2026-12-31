// How much a Page says, in words and characters, at the end of its "…": of the selected
// words or the marked blocks, where there are any, and of all its text.

import { inFigures, t } from "@loom/language";
import { DropdownMenuLabel, DropdownMenuSeparator } from "@loom/ui/components/dropdown-menu";
import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { MarkedBlocks } from "./blocks.ts";
import { openText } from "./outline.ts";
import { charactersIn, wordsIn } from "./words-in.ts";

/** Counted as the menu opens. Nothing for a Page that says nothing. */
export function WordCount({ pageId }: { pageId: string }) {
  const [counted] = useState(() => {
    const editor = openText(pageId);
    return editor ? countIn(editor) : null;
  });
  if (!counted || counted.words === 0) return null;
  const { words, characters, selected } = counted;
  const all = { count: words, number: inFigures(words) };
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>
        {selected !== null && (
          <p>{t("pages.counted.selected", { ...all, selected: inFigures(selected) })}</p>
        )}
        <p>
          {t("pages.counted.all", {
            words: t("pages.counted.words", all),
            characters: t("pages.counted.characters", {
              count: characters,
              number: inFigures(characters),
            }),
          })}
        </p>
      </DropdownMenuLabel>
    </>
  );
}

function countIn({ state: { doc, selection }, view }: Editor) {
  const text = doc.textBetween(0, doc.content.size, "\n");
  // Whoever pressed somewhere else since sees nothing selected, though the text still knows it.
  const shown = view.dom.ownerDocument.getSelection();
  const isShown =
    selection instanceof MarkedBlocks ||
    (shown !== null && !shown.isCollapsed && view.dom.contains(shown.anchorNode));
  const selected = isShown
    ? selection.ranges.map(({ $from, $to }) => doc.textBetween($from.pos, $to.pos, "\n")).join("\n")
    : "";
  return {
    words: wordsIn(text),
    characters: charactersIn(text),
    selected: wordsIn(selected) || null,
  };
}
