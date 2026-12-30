// Where the address is typed that some words of a Page lead to: in the bar over them,
// or in the card of the link they are already.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Input } from "@loom/ui/components/input";
import type { Editor } from "@tiptap/react";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { addressingIn, addressOf, linkWords, setAddressing } from "./link-editing.ts";
import type { PagesAround } from "./linked-pages.ts";

export function AddressField({
  editor,
  around,
  hasClose = false,
}: {
  editor: Editor;
  around: PagesAround;
  /** For a phone, which has no `Esc`. */
  hasClose?: boolean;
}) {
  const { view } = editor;
  const [{ now, inBar }] = useState(() => {
    const words = addressingIn(view.state);
    return { now: words ? addressOf(view.state, words) : "", inBar: words?.in === "bar" };
  });
  const [typed, setTyped] = useState(now);
  const [wrong, setWrong] = useState(false);
  const why = useId();
  const done = () => {
    setAddressing(view, null);
    view.focus();
  };
  const link = (address: string | null) => {
    // As the words stand now: others may have written before them.
    const words = addressingIn(view.state);
    if (words && !linkWords(view, words, address, around)) setWrong(true);
    else done();
  };
  return (
    <form
      className="flex w-96 max-w-full flex-wrap items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        link(typed);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        done();
      }}
      onBlur={({ currentTarget, relatedTarget }) => {
        // The person went on elsewhere, and not only to another window.
        if (currentTarget.contains(relatedTarget) || currentTarget.contains(document.activeElement))
          return;
        setAddressing(view, null);
      }}
    >
      <Input
        autoFocus
        className="flex-1 basis-32"
        inputMode="url"
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        aria-label={t("pages.link.address")}
        aria-invalid={wrong}
        aria-describedby={wrong ? why : undefined}
        placeholder={t("pages.link.example")}
        value={typed}
        onFocus={({ currentTarget }) => currentTarget.select()}
        onChange={({ target }) => {
          setTyped(target.value);
          setWrong(false);
        }}
      />
      {now && inBar && (
        <Button type="button" variant="ghost" size="sm" onClick={() => link(null)}>
          {t("common.remove")}
        </Button>
      )}
      <Button type="submit" size="sm">
        {now ? t("common.save") : t("pages.link.make")}
      </Button>
      {hasClose && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t("common.close")}
          onClick={done}
        >
          <X />
        </Button>
      )}
      {wrong && (
        <p id={why} role="alert" className="w-full px-1 py-0.5 text-destructive">
          {t("pages.link.wrong")}
        </p>
      )}
    </form>
  );
}
