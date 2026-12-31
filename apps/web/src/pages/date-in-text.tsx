// A Date in a line of text: "Today" on the day, with a bell where it reminds, and the panel
// of a row's Date to change it in. Where the text is only read, it is only words.

import { spanOf, type Property } from "@loom/contract";
import { dateInWords, remindersInWords } from "@loom/databases";
import { t } from "@loom/language";
import { dateNode, dateValueIn } from "@loom/pages";
import { touchSized } from "@loom/ui/lib/touch";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useToday } from "../databases/database-query.ts";
import { DayPanel } from "../databases/values/date-value.tsx";
import { notText } from "../find/drawn-text.ts";

/** Those just put in, which open their panel as they are drawn. */
const toOpen = new WeakSet<Node>();
export function openingItself(date: Node): Node {
  toOpen.add(date);
  return date;
}

const property = (): Property => ({
  id: "date-in-text",
  name: t("pages.date.name"),
  type: "date",
  position: 0,
  deleted: false,
});

export function DateInTextView({ node, editor: { view }, getPos }: ReactNodeViewProps) {
  const value = dateValueIn(node)!;
  const today = useToday();
  const [isOpen, setIsOpen] = useState(() => toOpen.delete(node));
  const shown = useRef<HTMLSpanElement>(null);
  /** What opened the panel: it is drawn before its panel has a place. */
  const [at, setAt] = useState<HTMLElement | null>(null);
  useEffect(() => setAt(shown.current), []);
  const own = spanOf(value)?.remind;
  const words = dateInWords(value, today);
  const says = own
    ? `${words}. ${t("databases.cell.reminds", { when: remindersInWords([own]) })}`
    : dateInWords(value);
  const drawn = (
    <>
      {words}
      {own && (
        <Bell aria-hidden {...notText} className="ml-1 inline size-[0.8em] align-[-0.06em]" />
      )}
    </>
  );
  /** Another value, or none, in its place, as a step of its own for Undo. */
  const keep = (next: string | null) => {
    const pos = getPos();
    if (pos === undefined || next === dateValueIn(node)) return;
    const { tr, schema } = view.state;
    if (next === null) tr.delete(pos, pos + node.nodeSize);
    else tr.replaceWith(pos, pos + node.nodeSize, dateNode(schema, next).mark(node.marks));
    view.dispatch(closeHistory(tr));
  };
  const close = () => {
    flushSync(() => setIsOpen(false));
    const pos = getPos();
    if (pos === undefined || touchSized()) return;
    // On after it and its space, as after a word that was typed.
    const { tr } = view.state;
    const end = Math.min(pos + 1, tr.doc.content.size);
    const isSpaced = tr.doc.resolve(end).nodeAfter?.text?.startsWith(" ");
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, isSpaced ? end + 1 : end)));
    view.focus();
  };
  return (
    <NodeViewWrapper as="span" className="date-in-text" title={says}>
      {view.editable ? (
        <span
          ref={shown}
          role="button"
          tabIndex={0}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-label={own ? says : words}
          onClick={() => setIsOpen(true)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            setIsOpen(true);
          }}
        >
          {drawn}
        </span>
      ) : (
        drawn
      )}
      {isOpen && at && today && (
        <DayPanel
          property={property()}
          value={value}
          today={today}
          label={t("pages.date.name")}
          at={at}
          keep={(next) => keep(next === null ? null : String(next))}
          close={close}
        />
      )}
    </NodeViewWrapper>
  );
}
