// Columns as the editor draws them: each as wide as the text says, with an edge between two
// of them that is dragged from one fixed point to the next. It is for a mouse alone; the
// block's menu has "Column width" for the keyboard and a thumb. Where the columns stand one
// under the other, page.css hides the edges.

import { t } from "@loom/language";
import { columnParts, ownWidths, widthsLike, widthsOf, withEdgeMoved } from "@loom/pages";
import type { NodeViewRenderer } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";

/** An edge that is held, from the press on. */
interface Held {
  edge: HTMLElement;
  index: number;
  /** Where the pointer was. */
  x: number;
  /** How wide one part is. */
  part: number;
  from: readonly number[];
  widths: readonly number[];
}

export const columnsView: NodeViewRenderer = ({ node, view, getPos }) => {
  let now: Node = node;
  let held: Held | null = null;
  const dom = document.createElement("div");
  dom.dataset["columns"] = "";
  const contentDOM = document.createElement("div");
  dom.append(contentDOM);
  const edges: HTMLElement[] = [];

  const show = () => {
    const own = held?.widths ?? ownWidths(now);
    if (own) dom.style.setProperty("--widths", own.map((each) => `minmax(0, ${each}fr)`).join(" "));
    else dom.style.removeProperty("--widths");
    while (edges.length >= now.childCount) edges.pop()!.remove();
    while (edges.length < now.childCount - 1) edges.push(edgeAt(edges.length));
    dom.style.setProperty("--gaps", String(edges.length));
    const widths = held?.widths ?? widthsOf(now);
    edges.forEach((edge, index) => {
      const before = widths.slice(0, index + 1).reduce((sum, each) => sum + each, 0);
      edge.style.setProperty("--before", String(before / columnParts));
    });
  };

  const letGo = () => {
    if (!held) return;
    delete held.edge.dataset["held"];
    held = null;
    window.removeEventListener("keydown", cancel, { capture: true });
    show();
  };
  const cancel = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    letGo();
  };
  const keep = (own: readonly number[] | null) => {
    const at = getPos();
    if (at === undefined || String(own) === String(ownWidths(now))) return;
    view.dispatch(closeHistory(view.state.tr.setNodeAttribute(at, "widths", own)));
  };

  function edgeAt(index: number): HTMLElement {
    const edge = document.createElement("span");
    edge.className = "column-edge";
    edge.contentEditable = "false";
    edge.setAttribute("aria-hidden", "true");
    edge.title = t("pages.block.dragColumns");
    edge.style.setProperty("--index", String(index));
    edge.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !view.editable) return;
      // The caret stays where it is.
      event.preventDefault();
      edge.setPointerCapture(event.pointerId);
      edge.dataset["held"] = "";
      const from = widthsOf(now);
      const column = contentDOM.children[index]!.getBoundingClientRect();
      const part = column.width / from[index]!;
      held = { edge, index, x: event.clientX, part, from, widths: from };
      window.addEventListener("keydown", cancel, { capture: true });
    });
    edge.addEventListener("pointermove", (event) => {
      if (!held) return;
      const { from, x, part } = held;
      const to = Math.round(from[index]! + (event.clientX - x) / part);
      held.widths = withEdgeMoved(from, index, to);
      show();
    });
    edge.addEventListener("pointerup", () => {
      if (!held) return;
      const { widths } = held;
      letGo();
      keep(widthsLike(widths));
    });
    edge.addEventListener("pointercancel", letGo);
    edge.addEventListener("dblclick", () => {
      if (view.editable) keep(null);
    });
    dom.append(edge);
    return edge;
  }
  show();

  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== node.type) return false;
      const isOther = next.childCount !== now.childCount || !sameWidths(next, now);
      now = next;
      // What is held isn't there any more as it was.
      if (isOther && held) letGo();
      else show();
      return true;
    },
    destroy: letGo,
    stopEvent: (event) => edges.includes(event.target as HTMLElement),
    ignoreMutation: (mutation) =>
      mutation.type !== "selection" && !contentDOM.contains(mutation.target),
  };
};

const sameWidths = (one: Node, other: Node): boolean =>
  String(ownWidths(one)) === String(ownWidths(other));
