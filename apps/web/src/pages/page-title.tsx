// A Page's title, typed where it stands. Enter goes on into the text.

import { maxPageTitle } from "@loom/contract";
import { Textarea } from "@loom/ui/components/textarea";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { movedCaret } from "./title-caret.ts";

export function PageTitle({
  title,
  field,
  readOnly,
  onType,
  onLeave,
}: {
  title: string;
  field: RefObject<HTMLTextAreaElement | null>;
  readOnly: boolean;
  onType: (title: string) => void;
  /** The person goes on into the text. */
  onLeave: () => void;
}) {
  // As the field last showed it, and where the caret was then: a title from
  // elsewhere would leave the caret at its end.
  const last = useRef({ title, from: 0, to: 0 });
  const remember = () => {
    const { value, selectionStart, selectionEnd } = field.current!;
    last.current = { title: value, from: selectionStart, to: selectionEnd };
  };
  useLayoutEffect(() => {
    const shown = field.current;
    const before = last.current;
    if (!shown || before.title === title) return;
    if (document.activeElement === shown) {
      shown.setSelectionRange(
        movedCaret(before.title, title, before.from),
        movedCaret(before.title, title, before.to),
      );
    }
    remember();
  });
  return (
    <h1>
      <Textarea
        ref={field}
        variant="title"
        className="block w-full"
        rows={1}
        aria-label="Page title"
        placeholder="Untitled"
        autoCapitalize="sentences"
        enterKeyHint="next"
        maxLength={maxPageTitle}
        readOnly={readOnly}
        value={title}
        onSelect={remember}
        onChange={(event) => {
          const { inputType } = event.nativeEvent as InputEvent;
          // A title is one line; what is pasted may have more.
          const typed = event.target.value.replaceAll(/[\r\n]+/g, " ");
          if (inputType === "insertLineBreak") {
            // A phone's keyboard may make a new line without a key of its own.
            event.target.value = title;
            onLeave();
            return;
          }
          remember();
          onType(typed);
        }}
        onKeyDown={(event) => {
          const { value, selectionStart, selectionEnd } = event.currentTarget;
          // While a word is composed, Enter only takes it.
          if (event.nativeEvent.isComposing) return;
          const atEnd = selectionStart === value.length && selectionEnd === value.length;
          if (event.key === "Enter" || (event.key === "ArrowDown" && atEnd)) {
            event.preventDefault();
            onLeave();
          }
        }}
      />
    </h1>
  );
}
