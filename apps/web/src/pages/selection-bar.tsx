// The bar over selected words: the kind of their block, how they look, and where they
// lead. Each has a shortcut, which does the same without it. It shows in quotes,
// callouts and cells too, and not over code, whose letters have no looks.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Kbd } from "@loom/ui/components/kbd";
import { Withheld } from "@loom/ui/components/withheld";
import { getMarkAttributes, isActive } from "@tiptap/core";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  Bold,
  Check,
  ChevronDown,
  Code,
  Highlighter,
  Italic,
  Link,
  PaintBucket,
  Strikethrough,
  type LucideIcon,
} from "lucide-react";
import {
  use,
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
import { kindChoices } from "./block-actions.ts";
import { kindOf, nameOfKind } from "./block-kinds.ts";
import { held } from "./blocks.ts";
import { addressingIn, askForAddress, selectedWords } from "./link-editing.ts";
import type { PagesAround } from "./linked-pages.ts";
import { StyleAround } from "./page-look.tsx";
import { SendingBlocksContext } from "./sending-blocks.ts";
import { seenOf } from "./seen-of.ts";

/** Between the words and the bar, and at least between the bar and the page's edge. */
const apart = 6;

/** The marks in @loom/pages, whose keys come with them. */
export const looks: { mark: Exclude<keyof typeof lookKeys, "link">; sign: LucideIcon }[] = [
  { mark: "bold", sign: Bold },
  { mark: "italic", sign: Italic },
  { mark: "strike", sign: Strikethrough },
  { mark: "highlight", sign: Highlighter },
  { mark: "code", sign: Code },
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
  const [lookMenu, setLookMenu] = useState(false);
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
  const shows = words !== null && (typing || menu || lookMenu || (now.isFocused && !pressed));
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
      aria-label={typing ? t("pages.link.name") : t("pages.writing.selected")}
      style={place}
      className="absolute z-30 flex w-max max-w-full items-center gap-px rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float animate-in duration-150 fade-in-0"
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
          {looks.map(({ mark, sign: Sign }) => (
            <LookButton
              key={mark}
              name={t(`pages.writing.${mark}`)}
              keys={lookKeys[mark]}
              pressed={isActive(state, mark)}
              onClick={() => editor.commands.toggleMark(mark)}
            >
              <Sign />
            </LookButton>
          ))}
          <LookButton
            name={t("pages.link.name")}
            keys={lookKeys.link}
            pressed={isActive(state, "link")}
            onClick={() => askForAddress(view)}
          >
            <Link />
          </LookButton>
          <LookMenu editor={editor} open={lookMenu} onOpenChange={setLookMenu} />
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

/** The looks that Claude made for this Page, for these words. Without any it isn't there. */
function LookMenu({
  editor,
  open,
  onOpenChange,
}: {
  editor: Editor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const ofPage = use(StyleAround)?.looks ?? [];
  const now = getMarkAttributes(editor.state, "looking")["look"] as string | undefined;
  if (ofPage.length === 0 && now === undefined) return null;
  // One that the Page has no more is there to be taken away.
  const names = new Set([...ofPage.map(({ name }) => name), ...(now === undefined ? [] : [now])]);
  const pick = (look: string | null) =>
    look === null
      ? editor.commands.unsetMark("looking")
      : editor.commands.setMark("looking", { look });
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="choice"
          size="icon-sm"
          tabIndex={-1}
          aria-label={t("pages.block.look")}
          aria-pressed={now !== undefined}
          title={t("pages.block.look")}
        >
          <PaintBucket />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.view.focus();
        }}
      >
        {[null, ...names].map((look) => (
          <DropdownMenuItem key={look ?? ""} onSelect={() => pick(look)}>
            {look ?? t("pages.block.noLook")}
            {look === (now ?? null) && <Check aria-label={t("shell.now")} className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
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
  const sending = use(SendingBlocksContext);
  const blocks = held(state);
  const kind = blocks && kindOf(state, blocks);
  if (!kind) return null;
  const platform = detectPlatform();
  const { now } = kind;
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          tabIndex={-1}
          aria-label={
            now
              ? t("pages.block.turnIntoNow", { kind: nameOfKind(now) })
              : t("pages.block.turnInto")
          }
        >
          {now ? nameOfKind(now) : t("pages.block.turnInto")}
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
        {kindChoices(view, kind, sending).map(({ id, name, sign: Sign, isNow, withheld, run }) => (
          <DropdownMenuItem key={id} disabled={Boolean(withheld)} onSelect={run}>
            <Sign />
            {withheld ? <Withheld why={withheld}>{name}</Withheld> : name}
            {isNow && <Check aria-label={t("shell.now")} />}
            {kindKeys[id] && (
              <span className="ml-auto flex pl-4 touch:hidden">
                <Kbd>{formatChord(kindKeys[id]!, platform)}</Kbd>
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
