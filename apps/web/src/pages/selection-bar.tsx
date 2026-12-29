// The bar over selected words: the kind of their block, how they look, and where they
// lead. Each has a shortcut, which does the same without it. It shows in quotes,
// callouts and cells too, and not over code, whose letters have no looks.

import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Kbd } from "@loom/ui/components/kbd";
import { isActive } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  Bold,
  Check,
  ChevronDown,
  Code,
  Italic,
  Link,
  Strikethrough,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { ariaShortcut, formatChord, type Chord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { kindKeys, lookKeys } from "../keyboard/text-keys.ts";
import { AddressField } from "./address-field.tsx";
import { AskAboutWords } from "./ask-claude.tsx";
import { act } from "./block-editing.ts";
import { turnsInto } from "./block-kinds.ts";
import { hasLines, held, kindsIn, turnInto } from "./blocks.ts";
import { addressingIn, askForAddress, selectedWords } from "./link-editing.ts";
import type { PagesAround } from "./linked-pages.ts";
import { seenOf } from "./seen-of.ts";

/** Between the words and the bar, and at least between the bar and the page's edge. */
const apart = 6;

/** The marks in @loom/pages, whose keys come with them. */
export const looks: { mark: keyof typeof lookKeys; name: string; sign: LucideIcon }[] = [
  { mark: "bold", name: "Bold", sign: Bold },
  { mark: "italic", name: "Italic", sign: Italic },
  { mark: "strike", name: "Strikethrough", sign: Strikethrough },
  { mark: "code", name: "Code", sign: Code },
];

export function SelectionBar({
  editor,
  frame,
  around,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  around: PagesAround;
}) {
  const { view } = editor;
  const now = useEditorState({
    editor,
    selector: ({ editor: { state, isFocused } }) => ({
      state,
      isFocused,
      typing: addressingIn(state)?.in === "bar",
    }),
    equalityFn: (a, b) =>
      a.state === b?.state && a.isFocused === b.isFocused && a.typing === b.typing,
  });
  const [pressed, setPressed] = useState(false);
  const [menu, setMenu] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>();

  // While the words are being selected, the bar would be in the way.
  useEffect(() => {
    const down = () => setPressed(true);
    const up = () => setPressed(false);
    view.dom.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      view.dom.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [view]);

  const { state, typing } = now;
  const words = typing ? addressingIn(state) : selectedWords(state);
  const shows = words !== null && (typing || menu || (now.isFocused && !pressed));
  const { from, to } = words ?? { from: 0, to: 0 };

  useLayoutEffect(() => {
    if (!shows) return;
    const put = () => {
      if (!frame.current || !bar.current) return;
      const box = frame.current.getBoundingClientRect();
      const page = seenOf(frame.current);
      const [first, last] = [view.coordsAtPos(from), view.coordsAtPos(to, -1)];
      const { width, height } = bar.current.getBoundingClientRect();
      const room = height + 2 * apart;
      const left = Math.max(0, Math.min(first.left - box.left - 12, box.width - width));
      if (first.top - room >= page.top && first.top <= page.bottom) {
        setPlace({ left, bottom: box.bottom - first.top + apart });
        return;
      }
      // Words that go on past both edges have it at the top of what is seen of them.
      const goOn = first.top < page.bottom && last.bottom > page.top;
      const below = goOn && last.bottom + room > page.bottom ? page.top : last.bottom;
      setPlace({ left, top: below - box.top + apart });
    };
    put();
    window.addEventListener("scroll", put, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", put, { capture: true });
  }, [view, frame, shows, typing, state, from, to]);

  if (!shows) return null;
  return (
    <div
      ref={bar}
      role={typing ? "group" : "toolbar"}
      aria-label={typing ? "Link" : "Selected text"}
      style={place}
      className="absolute z-30 flex w-max max-w-full items-center gap-px rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float"
      onMouseDown={(event) => {
        // The words stay selected.
        if (!(event.target as Element).closest("input")) event.preventDefault();
      }}
    >
      {typing ? (
        <AddressField editor={editor} around={around} />
      ) : (
        <>
          <KindMenu state={state} view={view} open={menu} onOpenChange={setMenu} />
          {looks.map(({ mark, name, sign: Sign }) => (
            <LookButton
              key={mark}
              name={name}
              keys={lookKeys[mark]}
              pressed={isActive(state, mark)}
              onClick={() => editor.commands.toggleMark(mark)}
            >
              <Sign />
            </LookButton>
          ))}
          <LookButton
            name="Link"
            keys={lookKeys.link}
            pressed={isActive(state, "link")}
            onClick={() => askForAddress(view)}
          >
            <Link />
          </LookButton>
          <AskAboutWords editor={editor} />
        </>
      )}
    </div>
  );
}

function LookButton({
  name,
  keys,
  pressed,
  onClick,
  children,
}: {
  name: string;
  keys: Chord;
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const platform = detectPlatform();
  return (
    <Button
      variant="choice"
      size="icon-sm"
      // From the keyboard its shortcut does it: the bar goes as the text loses the focus.
      tabIndex={-1}
      aria-label={name}
      aria-pressed={pressed}
      aria-keyshortcuts={ariaShortcut(keys, platform)}
      title={`${name} (${formatChord(keys, platform)})`}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/** What kind of block the words are in, and the others it can be. */
function KindMenu({
  state,
  view,
  open,
  onOpenChange,
}: {
  state: EditorState;
  view: EditorView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const blocks = held(state);
  const withText = blocks ? kindsIn(state.doc, blocks).filter(({ block }) => hasLines(block)) : [];
  // A table stays one.
  if (withText.length === 0) return null;
  const platform = detectPlatform();
  const now = turnsInto.find(({ is }) => withText.every(({ block, list }) => is(block, list)));
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          tabIndex={-1}
          aria-label={now ? `Turn into, now ${now.name}` : "Turn into"}
        >
          {now?.name ?? "Turn into"}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-56"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          view.focus();
        }}
      >
        {turnsInto.map((kind) => (
          <DropdownMenuItem
            key={kind.id}
            onSelect={() => {
              if (kind !== now) act(view, (tr, each) => turnInto(tr, each, kind.make));
            }}
          >
            <kind.sign />
            {kind.name}
            {kind === now && <Check aria-label="Now" />}
            {kindKeys[kind.id] && (
              <span className="ml-auto flex pl-4 touch:hidden">
                <Kbd>{formatChord(kindKeys[kind.id]!, platform)}</Kbd>
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
