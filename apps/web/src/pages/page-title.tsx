// A Page's title, typed where it stands. Enter goes on into the text.

import { maxPageTitle } from "@loom/contract";
import { t } from "@loom/language";
import { Textarea } from "@loom/ui/components/textarea";
import { use, useLayoutEffect, useRef, type RefObject } from "react";
import { FindingInPage, titleCopy } from "./page-find.tsx";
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
  // A field can't carry the marks of what is found, so a copy over it does.
  const finding = use(FindingInPage);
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
    <h1 className="page-title grid grid-cols-1 *:col-start-1 *:row-start-1">
      <Textarea
        ref={field}
        variant="title"
        className="block w-full"
        rows={1}
        aria-label={t("pages.pageTitle")}
        placeholder={t("common.untitled")}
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
      {finding && (
        <div
          {...titleCopy}
          aria-hidden
          className="pointer-events-none text-page-title wrap-break-word whitespace-pre-wrap text-strong"
        >
          {title}
        </div>
      )}
    </h1>
  );
}
