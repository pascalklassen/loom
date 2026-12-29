// The bar over a phone's keyboard: what "/", "+", the grip and the bar over selected
// words do on a computer. What it opens takes the keyboard's place, so the text stays
// in sight. Nothing here takes the focus from the text by itself, or the keyboard
// would go with every tap.

import { isPdf } from "@loom/contract";
import { attachmentOf, pictureWidths, type FileAttrs, type PictureWidth } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { Withheld } from "@loom/ui/components/withheld";
import { isActive } from "@tiptap/core";
import { redoDepth, undoDepth } from "@tiptap/pm/history";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  AtSign,
  Captions,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  GripVertical,
  Image,
  IndentDecrease,
  IndentIncrease,
  Link,
  MoveDown,
  MoveUp,
  Plus,
  Redo2,
  Ruler,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { use, useEffect, useRef, useState, type ReactNode } from "react";
import { useAttachment } from "../attachments/attachment-query.ts";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { Foot } from "../shell/foot.tsx";
import { pickFiles } from "./adding-files.ts";
import { AddressField } from "./address-field.tsx";
import { useAskAbout } from "./ask-claude.tsx";
import { act, addHere, grip } from "./block-editing.ts";
import { kindsFor, turnsInto, type LineKind } from "./block-kinds.ts";
import { tableItems, widthNames } from "./block-menu.tsx";
import {
  canMove,
  duplicate,
  hasLines,
  held,
  kindsIn,
  MarkedBlocks,
  moveBy,
  remove,
  turnInto,
} from "./blocks.ts";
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
import { looks } from "./selection-bar.tsx";
import { cellIn, changeTable } from "./table-editing.ts";

const panelNames: Record<Panel, string> = {
  add: "Add a block",
  block: "This block",
  kind: "Turn into",
};
const panelId = "writing-panel";

export function PhoneBar({ editor, around }: { editor: Editor; around: PagesAround }) {
  const { view } = editor;
  const { state, isFocused } = useEditorState({
    editor,
    selector: (now) => ({ state: now.editor.state, isFocused: now.editor.isFocused }),
    equalityFn: (a, b) => a.state === b?.state && a.isFocused === b.isFocused,
  });
  const askAbout = useAskAbout(editor);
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
        aria-label={typing ? "Link" : words ? "Selected text" : "Writing"}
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
                {looks.map(({ mark, name, sign }) => (
                  <Tool
                    key={mark}
                    name={name}
                    sign={sign}
                    aria-pressed={isActive(state, mark)}
                    onClick={() => editor.commands.toggleMark(mark)}
                  />
                ))}
                <Tool
                  name="Link"
                  sign={Link}
                  aria-pressed={isActive(state, "link")}
                  onClick={() => {
                    closePanel(view);
                    askForWholeLink(view);
                  }}
                />
                {askAbout && (
                  <Tool
                    name="Ask Claude about this"
                    sign={Sparkles}
                    onClick={() => leaveFor(() => askAbout(words))}
                  />
                )}
              </>
            ) : (
              <>
                <Tool name={panelNames.add} sign={Plus} {...opens("add")} />
                <Tool
                  name="Link a Page"
                  sign={AtSign}
                  disabled={!takesLink(state, caretOf(state))}
                  onClick={() => {
                    writeOn(view);
                    askForPage(view);
                  }}
                />
                <Tool
                  name="Add a photo or a file"
                  sign={Image}
                  onClick={() => {
                    closePanel(view);
                    pickFiles(view, "");
                    writeOn(view);
                  }}
                />
                <Tool name={panelNames.block} sign={GripVertical} {...opens("block")} />
                <Tool
                  name="Undo"
                  sign={Undo2}
                  disabled={undoDepth(state) === 0}
                  onClick={step(() => editor.commands.undo())}
                />
                <Tool
                  name="Redo"
                  sign={Redo2}
                  disabled={redoDepth(state) === 0}
                  onClick={step(() => editor.commands.redo())}
                />
              </>
            )}
            <span className="flex-1" />
            <Tool
              name="Put the keyboard away"
              sign={ChevronDown}
              onClick={() => leaveFor(() => {})}
            />
          </>
        )}
      </div>
      {panel && (
        <PanelBox
          key={panel}
          name={panelNames[panel]}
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
                  addHere(view, kind);
                  writeOn(view);
                }}
              >
                {kind.name}
              </Row>
            ))}
          {panel === "kind" && (
            <Kinds
              state={state}
              onPick={(kind) => {
                act(view, (tr, each) => turnInto(tr, each, kind.make));
                writeOn(view);
              }}
            />
          )}
          {panel === "block" && (
            <ThisBlock
              state={state}
              view={view}
              step={step}
              askAbout={askAbout && ((blocks) => leaveFor(() => askAbout(blocks)))}
            />
          )}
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

/** The blocks that have lines, and the kind they all are, if they are one. */
function kindHere(state: EditorState): { any: boolean; now: LineKind | undefined } {
  const blocks = held(state);
  const withLines = blocks ? kindsIn(state.doc, blocks).filter(({ block }) => hasLines(block)) : [];
  const now = turnsInto.find(({ is }) => withLines.every(({ block, list }) => is(block, list)));
  return { any: withLines.length > 0, now };
}

/** The kind of the block the words are in, by its sign. A table stays one. */
function KindButton({
  state,
  ...button
}: { state: EditorState } & Pick<
  React.ComponentProps<typeof Button>,
  "aria-expanded" | "aria-controls" | "onClick"
>) {
  const { any, now } = kindHere(state);
  if (!any) return null;
  return (
    <Tool
      name={now ? `Turn into, now ${now.name}` : "Turn into"}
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
  sign: Sign,
  withheld = null,
  destructive = false,
  link,
  children,
  ...button
}: {
  sign: LucideIcon;
  /** Why it can't be done now. */
  withheld?: string | null;
  destructive?: boolean;
  /** It leads there instead of doing something here. */
  link?: Pick<React.ComponentProps<"a">, "href" | "target" | "rel" | "download">;
  children: ReactNode;
} & Pick<React.ComponentProps<typeof Button>, "onClick" | "aria-pressed" | "aria-expanded">) {
  const content = (
    <>
      <Sign aria-hidden className={withheld ? "opacity-50" : undefined} />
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
      {destructive ? <span className="contents text-destructive">{content}</span> : content}
    </Button>
  );
}

function Kinds({ state, onPick }: { state: EditorState; onPick: (kind: LineKind) => void }) {
  const { now } = kindHere(state);
  return turnsInto.map((kind) => (
    <Row
      key={kind.id}
      sign={kind.sign}
      aria-pressed={kind === now}
      onClick={() => {
        if (kind !== now) onPick(kind);
      }}
    >
      {kind.name}
      {kind === now && <Check aria-hidden className="ml-auto" />}
    </Row>
  ));
}

/** What the grip's menu holds. It stays open, but for Delete. */
function ThisBlock({
  state,
  view,
  step,
  askAbout,
}: {
  state: EditorState;
  view: EditorView;
  step: (run: () => void) => () => void;
  askAbout: ReturnType<typeof useAskAbout>;
}) {
  const [choosing, setChoosing] = useState<"kind" | "width" | null>(null);
  const choose = (what: typeof choosing) => {
    // The row that was pressed goes, and would take the focus along.
    document.getElementById(panelId)!.focus({ preventScroll: true });
    setChoosing(what);
  };
  const { doc, selection } = state;
  const blocks = held(state)!;
  const first = selection.$from.nodeAfter!;
  const isOne = first.nodeSize === blocks.to - blocks.from;
  const file = isOne ? attachmentOf(first) : null;
  const back = (
    <Row sign={ChevronLeft} onClick={() => choose(null)}>
      Back
    </Row>
  );
  if (choosing === "width" && file) {
    return (
      <>
        {back}
        <Widths
          now={first.attrs["shown"] as PictureWidth}
          onPick={(width) =>
            step(() => act(view, (tr) => tr.setNodeAttribute(blocks.from, "shown", width)))()
          }
        />
      </>
    );
  }
  if (choosing === "kind") {
    return (
      <>
        {back}
        <Kinds
          state={state}
          onPick={(kind) => step(() => act(view, (tr, each) => turnInto(tr, each, kind.make)))()}
        />
      </>
    );
  }
  const move = (by: -1 | 1) => ({
    withheld: canMove(doc, blocks, by) ? null : by < 0 ? "It's at the top." : "It's at the bottom.",
    onClick: step(() => act(view, (tr, each) => moveBy(tr, each, by))),
  });
  const isItem = selection.$from.parent.type.isInGroup("list");
  const cell = cellIn(state, blocks.from);
  return (
    <>
      {first.type.name === "table" &&
        tableItems.map(({ change, name, sign }) => (
          <Row
            key={change}
            sign={sign}
            withheld={cell === null ? "Tap into a cell first." : null}
            onClick={step(() => act(view, (tr) => changeTable(tr, blocks.from, cell!, change)))}
          >
            {name}
          </Row>
        ))}
      {file && (
        <AttachmentRows view={view} at={blocks.from} file={file} onWidth={() => choose("width")} />
      )}
      {/* Side by side, whatever stands before them. */}
      <div className="col-span-2 grid grid-cols-2">
        <Row sign={MoveUp} {...move(-1)}>
          Move up
        </Row>
        <Row sign={MoveDown} {...move(1)}>
          Move down
        </Row>
      </div>
      {isItem && (
        <>
          <Row
            sign={IndentIncrease}
            withheld={withheldDent(state, "in")}
            onClick={step(() => dent(view, "in"))}
          >
            Indent
          </Row>
          <Row
            sign={IndentDecrease}
            withheld={withheldDent(state, "out")}
            onClick={step(() => dent(view, "out"))}
          >
            Outdent
          </Row>
        </>
      )}
      {kindHere(state).any && (
        <Row sign={Type} aria-expanded={false} onClick={() => choose("kind")}>
          Turn into
          <ChevronRight aria-hidden className="ml-auto" />
        </Row>
      )}
      <Row sign={Copy} onClick={step(() => act(view, duplicate))}>
        Duplicate
      </Row>
      {askAbout && (
        <Row sign={Sparkles} onClick={() => askAbout(blocks)}>
          Ask Claude
        </Row>
      )}
      <Row sign={Trash2} destructive onClick={step(() => act(view, remove))}>
        Delete
      </Row>
    </>
  );
}

/** What can be done to a picture or a file by itself. */
function AttachmentRows({
  view,
  at,
  file: { id, name },
  onWidth,
}: {
  view: EditorView;
  at: number;
  file: FileAttrs;
  onWidth: () => void;
}) {
  const server = use(AttachmentServerContext);
  const isHere = useAttachment(id, name).state === "here";
  const { type, attrs } = view.state.doc.nodeAt(at)!;
  return (
    <>
      {type.name === "picture" && (
        <>
          <Row sign={Ruler} aria-expanded={false} onClick={onWidth}>
            Width
            <ChevronRight aria-hidden className="ml-auto" />
          </Row>
          <Row
            sign={Captions}
            onClick={() => {
              closePanel(view);
              grip(view, { at, by: "caption" });
            }}
          >
            {attrs["caption"] ? "Change the caption" : "Add a caption"}
          </Row>
        </>
      )}
      {isHere && isPdf(name) && (
        <Row
          sign={ExternalLink}
          link={{ href: server.url(id, name), target: "_blank", rel: "noopener" }}
        >
          Open
        </Row>
      )}
      <Row
        sign={Download}
        withheld={isHere ? null : `Loom doesn't have ${name} yet, or any more.`}
        link={{ href: server.url(id, name, { save: true }), download: name }}
      >
        Download
      </Row>
    </>
  );
}

function Widths({ now, onPick }: { now: PictureWidth; onPick: (width: PictureWidth) => void }) {
  return pictureWidths.map((width) => (
    <Row
      key={width}
      sign={Ruler}
      aria-pressed={width === now}
      onClick={() => {
        if (width !== now) onPick(width);
      }}
    >
      {widthNames[width]}
      {width === now && <Check aria-hidden className="ml-auto" />}
    </Row>
  ));
}
