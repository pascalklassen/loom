// How much a Page says, in words and characters, at the end of its "…": of the selected
// words or the marked blocks, where there are any, and of all its text.

import { inFigures, t } from "@loom/language";
import { withTabNames } from "@loom/pages";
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
  const { selected } = counted;
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>
        {selected.words > 0 && <p>{t("pages.counted.selected", { counted: inWords(selected) })}</p>}
        <p>{inWords(counted)}</p>
      </DropdownMenuLabel>
    </>
  );
}

interface Counted {
  words: number;
  characters: number;
}
const countOf = (text: string): Counted => ({
  words: wordsIn(text),
  characters: charactersIn(text),
});
/** "15 words, 74 characters" */
const inWords = ({ words, characters }: Counted): string =>
  t("pages.counted.all", {
    words: t("pages.counted.words", { count: words, number: inFigures(words) }),
    characters: t("pages.counted.characters", {
      count: characters,
      number: inFigures(characters),
    }),
  });

function countIn({ state: { doc, selection }, view }: Editor): Counted & { selected: Counted } {
  const named = withTabNames(doc);
  const text = named.textBetween(0, named.content.size, "\n");
  // Whoever pressed somewhere else since sees nothing selected, though the text still knows it.
  const shown = view.dom.ownerDocument.getSelection();
  const isShown =
    selection instanceof MarkedBlocks ||
    (shown !== null && !shown.isCollapsed && view.dom.contains(shown.anchorNode));
  const selected = isShown
    ? selection.ranges.map(({ $from, $to }) => doc.textBetween($from.pos, $to.pos, "\n")).join("\n")
    : "";
  return { ...countOf(text), selected: countOf(selected) };
}
