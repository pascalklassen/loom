// The card of a link to a website, once the pointer rests on it: where it leads, with
// Copy, Edit and Remove, and to show it here where it is all of its line; in a text that can't be changed with Copy alone. A finger has
// no way to rest, so there a tap only opens it.

import { t } from "@loom/language";
import { embedAddress } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { Leaving } from "@loom/ui/components/leaving";
import { cn } from "@loom/ui/lib/class-names";
import { useEditorState, type Editor } from "@tiptap/react";
import { useRef, type RefObject } from "react";
import { copyText } from "../shell/copy-text.ts";
import { AddressField } from "./address-field.tsx";
import { lineOfLink, showWebsite } from "./block-editing.ts";
import { addressingIn, addressOf, linkAt, linkWords, setAddressing } from "./link-editing.ts";
import type { PagesAround } from "./linked-pages.ts";
import { isElsewhere } from "./shown-websites.ts";
import { usePlaceBeside, useRestedLink } from "./rested-link.ts";

export function LinkCard({
  editor,
  frame,
  around,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  /** Without them the link can't be changed: an old Version's. */
  around?: PagesAround;
}) {
  const { view } = editor;
  const { state, typing } = useEditorState({
    editor,
    selector: ({ editor: { state: now } }) => {
      const words = addressingIn(now);
      return { state: now, typing: words?.in === "card" ? words : null };
    },
    equalityFn: (a, b) => a.state === b?.state,
  });
  const card = useRef<HTMLDivElement>(null);
  const { rested, stay, leave, close } = useRestedLink(
    editor,
    "a[target=_blank]",
    (link) => linkAt(view.state, view.posAtDOM(link, 0)),
    typing !== null,
  );
  const words = typing ?? rested;
  const place = usePlaceBeside(
    editor,
    frame,
    card,
    { at: words?.from, line: rested?.line ?? 0 },
    typing ?? state,
  );

  if (!words) return null;
  const href = addressOf(state, words);
  const website = around ? embedAddress(href) : null;
  const line = website && isElsewhere(website) ? lineOfLink(state, words) : null;
  return (
    <div
      ref={card}
      role="group"
      aria-label={t("pages.link.name")}
      style={place}
      className="absolute z-30 flex w-max flex-wrap justify-end max-w-[min(100%,28rem)] items-center gap-1 rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float animate-in duration-150 fade-in-0"
      onPointerEnter={stay}
      onPointerLeave={() => {
        if (!typing) leave();
      }}
      onMouseDown={(event) => {
        // The caret stays in the text.
        if (!(event.target as Element).closest("input")) event.preventDefault();
      }}
    >
      <Leaving of={card} />
      {typing && around ? (
        <AddressField editor={editor} around={around} />
      ) : (
        <>
          <span
            title={href}
            className={cn(
              "min-w-0 flex-1 pr-1 pl-2 text-muted-foreground",
              // All of an address is read before its website is contacted.
              line ? "basis-full py-1 wrap-anywhere" : "truncate",
            )}
          >
            {href.replace(/^https?:\/\//, "").replace(/\/$/, "")}
          </span>
          <Button variant="ghost" size="sm" onClick={() => copyText(href, "link")}>
            {t("common.copy")}
          </Button>
          {around && (
            <>
              {line && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    close();
                    showWebsite(view, line, website!);
                  }}
                >
                  {t("pages.embed.showHere")}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAddressing(view, { from: words.from, to: words.to, in: "card" });
                  close();
                }}
              >
                {t("common.edit")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  linkWords(view, words, null, around);
                  close();
                }}
              >
                {t("common.remove")}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}
