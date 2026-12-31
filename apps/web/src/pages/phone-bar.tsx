// The bar over a phone's keyboard: what "/", "+", the grip and the bar over selected
// words do on a computer. What it opens takes the keyboard's place, so the text stays
// in sight. Nothing here takes the focus from the text by itself, or the keyboard
// would go with every tap.

import { pageTitle } from "@loom/contract";
import { t } from "@loom/language";
import { syncedIdOf } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { Withheld } from "@loom/ui/components/withheld";
import { ColourSwatch } from "@loom/ui/components/status";
import { useNavigate } from "@tanstack/react-router";
import { isActive } from "@tiptap/core";
import { redoDepth, undoDepth } from "@tiptap/pm/history";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  AtSign,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Image,
  IndentDecrease,
  IndentIncrease,
  Link,
  Plus,
  Redo2,
  RefreshCw,
  Sparkles,
  Type,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import {
  isValidElement,
  use,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { Foot } from "../shell/foot.tsx";
import { pageLink } from "../shell/links.ts";
import { pickFiles } from "./adding-files.ts";
import { AddressField } from "./address-field.tsx";
import { useAskAbout } from "./ask-claude.tsx";
import { kindChoices, useBlockActions, type BlockAction, type Choice } from "./block-actions.ts";
import { addHere } from "./block-editing.ts";
import { kindOf, kindsFor, nameOfKind } from "./block-kinds.ts";
import { held, MarkedBlocks } from "./blocks.ts";
import { useKeyboardPlace } from "./keyboard-place.ts";
import {
  addressingIn,
  askForAddress,
  askForPage,
  linkAt,
  selectedWords,
  setAddressing,
  takesLink,
} from "./link-editing.ts";
import type { PagesAround } from "./linked-pages.ts";
import {
  closePanel,
  dent,
  leavePanel,
  openPanel,
  panelIn,
  showCaret,
  withheldDent,
  writeOn,
  type Panel,
} from "./phone-panel.ts";
import { SendingBlocksContext } from "./sending-blocks.ts";
import { PageIcon } from "./page-icon.tsx";
import { looks } from "./selection-bar.tsx";
import { syncedAround } from "./synced-editing.ts";
import { useSyncedPages } from "./synced-view.tsx";

const panelName = (panel: Panel): string =>
  ({
    add: t("pages.add.block"),
    block: t("pages.block.this"),
    kind: t("pages.block.turnInto"),
  })[panel];
const panelId = "writing-panel";
/** Among what "This block" opens, next to the names of its actions. */
const syncedPages = "synced-pages";

export function PhoneBar({ editor, around }: { editor: Editor; around: PagesAround }) {
  const { view } = editor;
  const { state, isFocused } = useEditorState({
    editor,
    selector: (now) => ({ state: now.editor.state, isFocused: now.editor.isFocused }),
    equalityFn: (a, b) => a.state === b?.state && a.isFocused === b.isFocused,
  });
  const askAbout = useAskAbout(editor);
  const sending = use(SendingBlocksContext);
  const panel = panelIn(state);
  const height = useKeyboardPlace(panel !== null);
  const typing = addressingIn(state)?.in === "bar";
  // Without this bar nothing would shut it.
  useEffect(
    () => () => {
      if (!editor.isDestroyed) closePanel(editor.view);
    },
    [editor],
  );
  if (!isFocused && !panel && !typing) return null;

  const words = selectedWords(state);
  const toggle = (which: Panel) => (panel === which ? writeOn(view) : openPanel(view, which));
  /** A panel shuts by itself with the block it was about; the person writes on then. */
  const step = (run: () => void) => () => {
    run();
    if (panel && !panelIn(view.state)) writeOn(view);
    else if (panel) showCaret(view);
  };
  /** The person goes on elsewhere, which the keyboard would cover. */
  const leaveFor = (go: () => void) => {
    closePanel(view);
    view.dom.blur();
    go();
  };
  const opens = (which: Panel) => ({
    "aria-expanded": panel === which,
    "aria-controls": panel === which ? panelId : undefined,
    onClick: () => toggle(which),
  });
  return (
    <Foot>
      <div
        role={typing ? "group" : "toolbar"}
        aria-label={
          typing
            ? t("pages.link.name")
            : words
              ? t("pages.writing.selected")
              : t("pages.writing.name")
        }
        className="flex min-h-12 items-center border-t bg-background px-1 text-row"
        onMouseDown={keepFocus}
      >
        {typing ? (
          <AddressField editor={editor} around={around} hasClose />
        ) : (
          <>
            {words ? (
              <>
                <KindButton state={state} {...opens("kind")} />
                {looks.map(({ mark, sign }) => (
                  <Tool
                    key={mark}
                    name={t(`pages.writing.${mark}`)}
                    sign={sign}
                    aria-pressed={isActive(state, mark)}
                    onClick={() => editor.commands.toggleMark(mark)}
                  />
                ))}
                <Tool
                  name={t("pages.link.name")}
                  sign={Link}
                  aria-pressed={isActive(state, "link")}
                  onClick={() => {
                    closePanel(view);
                    askForWholeLink(view);
                  }}
                />
                {askAbout && (
                  <Tool
                    name={t("pages.ask.aboutThis")}
                    sign={Sparkles}
                    onClick={() => leaveFor(() => askAbout(words))}
                  />
                )}
              </>
            ) : (
              <>
                <Tool name={panelName("add")} sign={Plus} {...opens("add")} />
                <Tool
                  name={t("pages.link.to")}
                  sign={AtSign}
                  disabled={!takesLink(state, caretOf(state))}
                  onClick={() => {
                    writeOn(view);
                    askForPage(view);
                  }}
                />
                <Tool
                  name={t("pages.writing.addFile")}
                  sign={Image}
                  onClick={() => {
                    closePanel(view);
                    pickFiles(view, "");
                    writeOn(view);
                  }}
                />
                <Tool name={panelName("block")} sign={GripVertical} {...opens("block")} />
                <Tool
                  name={t("common.undo")}
                  sign={Undo2}
                  disabled={undoDepth(state) === 0}
                  onClick={step(() => editor.commands.undo())}
                />
                <Tool
                  name={t("pages.writing.redo")}
                  sign={Redo2}
                  disabled={redoDepth(state) === 0}
                  onClick={step(() => editor.commands.redo())}
                />
              </>
            )}
            <span className="flex-1" />
            {/* Beside all the looks there is no room, and a tap on the text brings it back. */}
            {!words && (
              <Tool
                name={t("pages.writing.keyboardAway")}
                sign={ChevronDown}
                onClick={() => leaveFor(() => {})}
              />
            )}
          </>
        )}
      </div>
      {panel && (
        <PanelBox
          key={panel}
          name={panelName(panel)}
          height={height}
          onClose={() => writeOn(view)}
          onLeave={() => leavePanel(view)}
        >
          {panel === "add" &&
            kindsFor("").map((kind) => (
              <Row
                key={kind.id}
                sign={kind.sign}
                onClick={() => {
                  closePanel(view);
                  addHere(view, kind, around);
                  writeOn(view);
                }}
              >
                {nameOfKind(kind)}
              </Row>
            ))}
          {panel === "kind" && (
            <Choices
              of={kindChoices(view, kindHere(state)!, sending)}
              onPick={(choice) => {
                if (choice.isNow) return;
                choice.run();
                writeOn(view);
              }}
            />
          )}
          {panel === "block" && <ThisBlock editor={editor} step={step} onLeave={leaveFor} />}
        </PanelBox>
      )}
    </Foot>
  );
}

/** A tap that is let through would take the focus, and the keyboard would go. */
function keepFocus(event: React.MouseEvent): void {
  if (!(event.target as Element).closest("input")) event.preventDefault();
}

/** Where the caret is, or would be once the block that is marked lets go of it. */
function caretOf(state: EditorState): number | null {
  const { selection } = state;
  if (selection instanceof MarkedBlocks) return panelIn(state) ? selection.caret : null;
  return selection.$head.parent.inlineContent ? selection.head : null;
}

/** For words in a link all of it: a tap that holds selects one word alone. */
function askForWholeLink(view: EditorView): void {
  const words = selectedWords(view.state);
  const link = words && linkAt(view.state, words.from);
  if (link && link.to >= words.to) {
    setAddressing(view, { from: link.from, to: link.to, in: "bar" });
  } else askForAddress(view);
}

// ---------------------------------------------------------------- the bar's buttons

function Tool({
  name,
  sign: Sign,
  ...button
}: { name: string; sign: LucideIcon } & Omit<React.ComponentProps<typeof Button>, "name">) {
  return (
    <Button
      variant={"aria-pressed" in button ? "choice" : "ghost"}
      size="icon-lg"
      // From a keyboard its keys do all of this.
      tabIndex={-1}
      aria-label={name}
      title={name}
      {...button}
    >
      <Sign />
    </Button>
  );
}

const kindHere = (state: EditorState) => {
  const blocks = held(state);
  return blocks && kindOf(state, blocks);
};

/** The kind of the block the words are in, by its sign. A table stays one. */
function KindButton({
  state,
  ...button
}: { state: EditorState } & Pick<
  React.ComponentProps<typeof Button>,
  "aria-expanded" | "aria-controls" | "onClick"
>) {
  const kind = kindHere(state);
  if (!kind) return null;
  const { now } = kind;
  return (
    <Tool
      name={
        now ? t("pages.block.turnIntoNow", { kind: nameOfKind(now) }) : t("pages.block.turnInto")
      }
      sign={now?.sign ?? Type}
      {...button}
    />
  );
}

// ---------------------------------------------------------------- the panels

/** What stands in the keyboard's place. It has the focus, so `Esc` shuts it, and going elsewhere too. */
function PanelBox({
  name,
  height,
  onClose,
  onLeave,
  children,
}: {
  name: string;
  height: number;
  onClose: () => void;
  onLeave: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current!.focus({ preventScroll: true });
    // What it is about is drawn (phone-panel.ts). Selected for the browser too, a tap in a
    // marked block would select it all.
    document.getSelection()!.removeAllRanges();
  }, []);
  return (
    <div
      ref={box}
      id={panelId}
      role="group"
      aria-label={name}
      tabIndex={-1}
      style={{ height }}
      className="overflow-y-auto overscroll-contain bg-sidebar text-sidebar-foreground outline-none"
      onMouseDown={keepFocus}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onBlur={({ currentTarget }) => {
        // Not when the person only went to another app, or on to a row of it.
        requestAnimationFrame(() => {
          if (currentTarget.isConnected && !currentTarget.contains(document.activeElement)) {
            onLeave();
          }
        });
      }}
    >
      <div className="grid grid-cols-2 p-1.5 sm:grid-cols-3">{children}</div>
    </div>
  );
}

function Row({
  sign,
  withheld = null,
  link,
  children,
  ...button
}: {
  /** The sign of what it does, or the icon of what it leads to. */
  sign: LucideIcon | ReactElement;
  /** Why it can't be done now. */
  withheld?: string | null;
  /** It leads there instead of doing something here. */
  link?: Pick<React.ComponentProps<"a">, "href" | "target" | "rel" | "download">;
  children: ReactNode;
} & Pick<React.ComponentProps<typeof Button>, "onClick" | "aria-pressed" | "aria-expanded">) {
  const content = (
    <>
      {isValidElement(sign) ? (
        sign
      ) : (
        <SignOf sign={sign} className={withheld ? "opacity-50" : undefined} />
      )}
      {withheld ? <Withheld why={withheld}>{children}</Withheld> : children}
    </>
  );
  if (link && withheld === null) {
    return (
      <Button variant="ghost" size="panel-row" asChild>
        <a {...link}>{content}</a>
      </Button>
    );
  }
  return (
    <Button
      variant={button["aria-pressed"] === undefined ? "ghost" : "choice"}
      size="panel-row"
      aria-disabled={withheld !== null || undefined}
      {...button}
      onClick={withheld === null ? button.onClick : undefined}
    >
      {content}
    </Button>
  );
}

const SignOf = ({ sign: Sign, className }: { sign: LucideIcon; className: string | undefined }) => (
  <Sign aria-hidden className={className} />
);

/** What one is picked from, with a check at the one it is. */
function Choices({
  of,
  sign,
  onPick,
}: {
  of: Choice[];
  /** For those without one of their own. */
  sign?: LucideIcon;
  onPick: (choice: Choice) => void;
}) {
  return of.map((choice) => (
    <Row
      key={choice.name}
      sign={choice.swatch ? <ColourSwatch colour={choice.swatch} /> : (choice.sign ?? sign)!}
      withheld={choice.withheld ?? null}
      aria-pressed={choice.isNow}
      onClick={() => onPick(choice)}
    >
      {choice.name}
      {choice.isNow && <Check aria-hidden className="ml-auto" />}
    </Row>
  ));
}

/** In how many Pages the synced block stands, which opens the others. In no other there is nothing to say. */
function SyncedRow({ id, onOpen }: { id: string; onOpen: () => void }) {
  const { count, others } = useSyncedPages(id);
  if (others.length === 0) return null;
  return (
    <Row sign={RefreshCw} aria-expanded={false} onClick={onOpen}>
      {t("pages.synced.inPages", { count })}
      <ChevronRight aria-hidden className="ml-auto" />
    </Row>
  );
}

/** The other Pages it stands in, each a way there. */
function SyncedPages({ id, onLeave }: { id: string; onLeave: (go: () => void) => void }) {
  const { others } = useSyncedPages(id);
  const navigate = useNavigate();
  return others.map((page) => (
    <Row
      key={page.id}
      sign={<PageIcon {...page} />}
      onClick={() => onLeave(() => void navigate(pageLink(page)))}
    >
      {pageTitle(page)}
    </Row>
  ));
}

/** What the grip's menu holds, and in and out. It stays open, but for Delete. */
function ThisBlock({
  editor,
  step,
  onLeave,
}: {
  editor: Editor;
  step: (run: () => void) => () => void;
  /** The person goes on elsewhere. */
  onLeave: (go: () => void) => void;
}) {
  const { state, view } = editor;
  /** By its name, as each step makes the actions anew. */
  const [picking, setPicking] = useState<string | null>(null);
  const blocks = held(state);
  const syncedAt = blocks && syncedAround(state.doc, blocks);
  const syncedId = syncedAt === null ? null : syncedIdOf(state.doc.nodeAt(syncedAt));
  const actions = useBlockActions(editor, "tap");
  if (!actions) return null;
  const {
    own,
    columns,
    look,
    card,
    turnInto,
    duplicate,
    copyLink,
    synced,
    moveTo,
    moves,
    ask,
    remove,
  } = actions;
  const pick = (from: string | null) => {
    // The row that was pressed goes, and would take the focus along.
    document.getElementById(panelId)!.focus({ preventScroll: true });
    setPicking(from);
  };
  const back = (
    <Row sign={ChevronLeft} onClick={() => pick(null)}>
      {t("shell.back")}
    </Row>
  );
  if (picking === syncedPages && syncedId !== null) {
    return (
      <>
        {back}
        <SyncedPages id={syncedId} onLeave={onLeave} />
      </>
    );
  }
  const picked = [...own, turnInto, look, ...card, ...columns].find(
    (action) => action?.name === picking,
  );
  if (picked && "choices" in picked) {
    return (
      <>
        {back}
        <Choices of={picked.choices} sign={picked.sign} onPick={({ run }) => step(run)()} />
      </>
    );
  }
  const rowOf = (action: BlockAction) => {
    const { name, sign } = action;
    if ("choices" in action) {
      return (
        <Row key={name} sign={sign} aria-expanded={false} onClick={() => pick(name)}>
          {name}
          <ChevronRight aria-hidden className="ml-auto" />
        </Row>
      );
    }
    if ("link" in action) {
      return (
        <Row key={name} sign={sign} link={action.link}>
          {name}
        </Row>
      );
    }
    const { goesTo, run, withheld } = action;
    const onClick = {
      chat: () => onLeave(run),
      dialog: () => onLeave(run),
      caption: () => {
        closePanel(view);
        run();
      },
      here: step(run),
    }[goesTo ?? "here"];
    return (
      <Row key={name} sign={sign} withheld={withheld} onClick={onClick}>
        {name}
      </Row>
    );
  };
  const isItem = state.selection.$from.parent.type.isInGroup("list");
  return (
    <>
      {own.map(rowOf)}
      {/* Side by side, whatever stands before them. */}
      <div className="col-span-2 grid grid-cols-2">{moves.map(rowOf)}</div>
      {isItem && (
        <>
          <Row
            sign={IndentIncrease}
            withheld={withheldDent(state, "in")}
            onClick={step(() => dent(view, "in"))}
          >
            {t("pages.block.indent")}
          </Row>
          <Row
            sign={IndentDecrease}
            withheld={withheldDent(state, "out")}
            onClick={step(() => dent(view, "out"))}
          >
            {t("pages.block.outdent")}
          </Row>
        </>
      )}
      {syncedId !== null && <SyncedRow id={syncedId} onOpen={() => pick(syncedPages)} />}
      {[
        turnInto,
        look,
        ...card,
        ...columns,
        duplicate,
        copyLink,
        ...synced,
        moveTo,
        ask,
        remove,
      ].map((action) => action && rowOf(action))}
    </>
  );
}
