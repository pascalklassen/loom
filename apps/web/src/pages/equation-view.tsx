// An equation in a Page's text, in a line or as a block: drawn from its TeX, which a press
// opens in a panel. What is typed there is drawn in the text at once. Where the text is only
// read, it is only drawn.

import { t } from "@loom/language";
import { equationIn } from "@loom/pages";
import { MarkedTextarea } from "@loom/ui/components/textarea";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { closeHistory } from "@tiptap/pm/history";
import { Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { NodeViewWrapper, useEditorState, type ReactNodeViewProps } from "@tiptap/react";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { notText } from "../find/drawn-text.ts";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { useDraw } from "./katex.ts";
import { opensItself } from "./opening-itself.ts";

export function EquationView({ node, editor, getPos }: ReactNodeViewProps) {
  const { view } = editor;
  const tex = equationIn(node)!;
  const inBlock = node.isBlock;
  const editable = useEditorState({ editor, selector: (state) => state.editor.isEditable });
  const [isOpen, setIsOpen] = useState(() => opensItself(node));
  /** As it is typed; null while nothing was changed. */
  const [typed, setTyped] = useState<string | null>(null);
  const shown = useRef<HTMLButtonElement>(null);
  /** What opened the panel: it is drawn before its panel has a place. */
  const [at, setAt] = useState<HTMLElement | null>(null);
  useEffect(() => setAt(shown.current), []);
  const drawn = <Drawn tex={typed ?? tex} inBlock={inBlock} isTyped={isOpen} />;
  const close = (by: "esc" | "leaving") => {
    flushSync(() => setIsOpen(false));
    const pos = getPos();
    if (pos === undefined) return;
    const said = by === "esc" ? tex : (typed ?? tex).trim();
    keep(view, pos, said);
    setTyped(null);
    if (!touchSized()) goOnAfter(view, pos, said !== "");
  };
  return (
    <NodeViewWrapper
      as={inBlock ? "div" : "span"}
      className={cn("equation", !tex && !typed && "is-empty")}
      {...notText}
    >
      {editable ? (
        <span
          ref={shown}
          role="button"
          tabIndex={0}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          className={inBlock ? "touch:min-h-11" : undefined}
          onClick={() => setIsOpen(true)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            setIsOpen(true);
          }}
        >
          {/* As no name of its own: what a label says has to be what shows. */}
          {tex && (
            <span className="sr-only">{t("pages.equation.says", { tex: typed ?? tex })}</span>
          )}
          <span aria-hidden={tex !== ""}>{drawn}</span>
        </span>
      ) : (
        drawn
      )}
      {isOpen && at && (
        <EquationPanel
          tex={typed ?? tex}
          inBlock={inBlock}
          at={at}
          onType={setTyped}
          close={close}
        />
      )}
    </NodeViewWrapper>
  );
}

/** Keeps what was typed as a step of its own for Undo. Without any TeX there is no equation. */
function keep(view: EditorView, pos: number, tex: string): void {
  const { tr } = view.state;
  const node = tr.doc.nodeAt(pos);
  if (!node || (tex !== "" && tex === equationIn(node))) return;
  if (tex !== "") tr.setNodeAttribute(pos, "tex", tex);
  else if (node.isInline) tr.delete(pos, pos + node.nodeSize);
  else tr.replaceWith(pos, pos + node.nodeSize, view.state.schema.nodes["paragraph"]!.create());
  view.dispatch(closeHistory(tr));
}

/** The caret goes on after it, and after its space, as after a word that was typed. */
function goOnAfter(view: EditorView, pos: number, isThere: boolean): void {
  const { tr } = view.state;
  const place = tr.doc.resolve(Math.min(pos + 1, tr.doc.content.size));
  if (!place.parent.isTextblock) {
    // Without TeX there is an empty line in the place of a block.
    tr.setSelection(Selection.near(isThere ? place : tr.doc.resolve(pos + 1)));
  } else {
    const end = isThere ? place.pos : pos;
    const isSpaced = isThere && place.nodeAfter?.text?.startsWith(" ");
    tr.setSelection(TextSelection.create(tr.doc, isSpaced ? end + 1 : end));
  }
  view.dispatch(tr);
  view.focus();
}

/** Drawn, or its TeX as it stands where that can't be drawn. */
function Drawn({ tex, inBlock, isTyped }: { tex: string; inBlock: boolean; isTyped: boolean }) {
  const draw = useDraw();
  const html = draw && tex.trim() !== "" ? draw(tex, inBlock) : null;
  // While it is typed, what could be drawn last stays.
  const [last, setLast] = useState<string | null>(null);
  if (typeof html === "string" && html !== last) setLast(html);
  if (tex.trim() === "") return <span className="new">{t("pages.equation.new")}</span>;
  const now = typeof html === "string" ? html : isTyped ? last : null;
  // KaTeX's own, which has no script and leads nowhere (katex.ts).
  if (now !== null) return <span className="drawn" dangerouslySetInnerHTML={{ __html: now }} />;
  return (
    <code
      aria-busy={draw === undefined || undefined}
      title={draw && t("pages.equation.wrong")}
      className={cn(!draw && "invisible")}
    >
      {tex}
    </code>
  );
}

function EquationPanel({
  tex,
  inBlock,
  at,
  onType,
  close,
}: {
  tex: string;
  inBlock: boolean;
  at: HTMLElement;
  onType: (tex: string) => void;
  close: (by: "esc" | "leaving") => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const why = useId();
  const draw = useDraw();
  const drawn = tex.trim() === "" ? undefined : draw?.(tex, inBlock);
  const wrong = typeof drawn === "object" ? drawn : null;
  return (
    <Panel
      open
      kind="formula"
      anchor={at}
      title={t("pages.equation.name")}
      field={field}
      onClose={close}
    >
      {/* A phone's sheet lies over the text it is drawn in. */}
      <div
        className={cn(
          // TeX that can't be drawn is in the field already.
          "max-h-40 shrink-0 overflow-auto px-1 text-document has-[code]:hidden md:hidden",
          inBlock && "equation-block",
        )}
      >
        <div className="equation">
          <Drawn tex={tex} inBlock={inBlock} isTyped />
        </div>
      </div>
      <MarkedTextarea
        ref={field}
        autoFocus
        aria-label={t("pages.equation.tex")}
        aria-describedby={why}
        placeholder={t("pages.equation.example")}
        enterKeyHint="done"
        value={tex}
        marked={wrong?.at == null || wrong.at >= tex.length ? undefined : { from: wrong.at, to: 0 }}
        onChange={({ target }) => onType(target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          close("leaving");
        }}
      />
      <p id={why} role="status" className="px-1 text-xs text-muted-foreground">
        {wrong
          ? t("pages.equation.wrong")
          : !touchSized() &&
            t("pages.equation.keys", { newLine: formatChord("Shift+Enter", detectPlatform()) })}
      </p>
    </Panel>
  );
}
