// Says when what is typed can't be kept on this device, or wasn't, with the words to
// copy. It is part of the frame, over or under the page, so it is there however far the
// person has scrolled.

import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { copyText } from "../shell/copy-text.ts";
import { useLinkNames } from "./linked.ts";
import { useShallow } from "zustand/react/shallow";
import { useSending } from "../attachments/sending.ts";
import { useUnsent } from "./unsent-store.ts";

/** What the caret's line has below it at least, as while typing (page-text.tsx). */
const clear = 48;

export function KeepingTrouble({ main }: Props) {
  const trouble = useUnsent((state) => state.trouble);
  // While they are being sent there is nothing to say.
  const files = useSending(
    useShallow(({ files: sending, notKept }) =>
      Object.entries(notKept).flatMap(([id, name]) => (sending[id]?.waits ? [name] : [])),
    ),
  );
  if (trouble) return <WordsTrouble {...trouble} main={main} />;
  return files.length > 0 && <Trouble says={noRoomFor(files)} words="" main={main} />;
}

interface Props {
  main: RefObject<HTMLElement | null>;
}

function WordsTrouble({
  why,
  words,
  main,
}: Props & NonNullable<ReturnType<typeof useUnsent.getState>["trouble"]>) {
  const nameOf = useLinkNames();
  return <Trouble says={troubleWords[why]} words={words(nameOf)} main={main} />;
}

function Trouble({
  says,
  words,
  main,
}: Props & {
  says: string;
  /** What wasn't sent, to copy; "" when there is nothing a clipboard can take. */
  words: string;
}) {
  const note = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  // It comes while the person types, and their line stays where it is: the note goes
  // under the page, or over it when it would be on that line.
  useLayoutEffect(() => {
    const page = main.current;
    // Opened with the frame it comes before the page, where nobody types yet.
    const line = page && caretLine(page);
    if (line && line.bottom + clear > page.getBoundingClientRect().bottom) setOver(true);
  }, [main]);
  useLayoutEffect(() => {
    if (!over) return;
    // With something beside it the page scrolls by itself (with-side.tsx).
    const page = main.current!.querySelector("[data-page-column]") ?? main.current!;
    const { offsetHeight } = note.current!;
    page.scrollTop += offsetHeight;
    return () => {
      page.scrollTop -= offsetHeight;
    };
  }, [main, over]);

  return (
    <div ref={note} role="alert" className={cn("shrink-0 bg-card", !over && "order-last")}>
      <div className="mx-auto flex w-full max-w-200 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-14">
        <p className="min-w-0 flex-1 basis-56 text-row">{says}</p>
        {words && (
          <Button variant="outline" onClick={() => copyText(words, "text")}>
            Copy what wasn't sent
          </Button>
        )}
      </div>
    </div>
  );
}

/** Where the person types in `page`. */
function caretLine(page: HTMLElement): DOMRect | undefined {
  const field = document.activeElement;
  if (!page.contains(field)) return undefined;
  const { focusNode, focusOffset } = document.getSelection()!;
  if (!(field as HTMLElement).isContentEditable || !focusNode)
    return field!.getBoundingClientRect();
  const caret = document.createRange();
  caret.setStart(focusNode, focusOffset);
  // One in an empty line has no box of its own.
  if (caret.getClientRects().length > 0) return caret.getBoundingClientRect();
  return (
    focusNode instanceof Element ? focusNode : focusNode.parentElement!
  ).getBoundingClientRect();
}

const troubleWords = {
  full: "This device has no room left to keep what you type. You can go on as soon as Loom is reached again. Copy your last words to be safe.",
  cleared:
    "Your browser threw away what Loom had kept on this device. It's kept again now, but copy your last words to be safe.",
};

const noRoomFor = (names: readonly string[]): string => {
  const [what, it] = names.length === 1 ? [names[0], "it's"] : [`${names.length} files`, "they're"];
  return `This device has no room left to keep ${what} until ${it} sent. Leave Loom open until it is reached again.`;
};
