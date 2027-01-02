// Columns as the editor draws them: each as wide as the text says, with an edge between two
// of them that is dragged. It goes along with the pointer, and once it is let go it glides to
// the nearest of the fixed points. It is for a mouse alone; the block's menu has "Column width" for the keyboard and a thumb. Where the columns stand one
// under the other, page.css hides the edges.

import { t } from "@loom/language";
import { columnParts, ownWidths, widthsLike, widthsOf, withEdgeMoved } from "@loom/pages";
import type { NodeViewRenderer } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { glide, resizeTracks, settled } from "@loom/ui/lib/motion";

/** An edge that is held, from the press on. */
interface Held {
  edge: HTMLElement;
  index: number;
  /** Where the pointer was. */
  x: number;
  /** How wide one part is. */
  part: number;
  from: readonly number[];
  /** How wide they are drawn, which may be between two of the fixed points. */
  drawn: readonly number[];
  /** How wide they are once it is let go. */
  widths: readonly number[];
}

/** Where the columns and their edges are now; null where they stand one under the other. */
function placesIn(columns: HTMLElement) {
  const { left } = columns.getBoundingClientRect();
  const [grid, ...edges] = columns.children;
  const boxes = [...grid!.children].map((column) => column.getBoundingClientRect());
  if (boxes[0]!.left === boxes[1]!.left) return null;
  return {
    widths: boxes.map(({ width }) => width),
    edges: edges.map((edge) => edge.getBoundingClientRect().left - left),
  };
}

/** Makes a change to how wide these columns are, and lets them and their edges glide there. */
export function glideWidths(columns: HTMLElement, change: () => void): void {
  const before = placesIn(columns);
  change();
  const [grid, ...edges] = columns.children;
  for (const each of [grid!, ...edges]) settled(each);
  const after = placesIn(columns);
  if (!before || !after || before.widths.length !== after.widths.length) return;
  resizeTracks(grid as HTMLElement, [before.widths, after.widths]);
  for (const [index, edge] of edges.entries()) {
    glide(edge, { x: before.edges[index]! - after.edges[index]!, y: 0 });
  }
}

/** The track of a column so many twelfths wide, of the room that page.css says there is for them. */
const trackOf = (twelfths: number): string =>
  `calc((100% - var(--gaps-out)) * ${twelfths / columnParts} - var(--gap-in-each))`;

/** Whether there is nothing in any of them but boxes, which stand as near to each other as cards do. */
const holdsBoxes = (columns: Node): boolean =>
  columns.children.every(({ children }) =>
    children.every(({ type }) => type.name === "styled" || type.name === "card"),
  );

export const columnsView: NodeViewRenderer = ({ node, view, getPos }) => {
  let now: Node = node;
  let held: Held | null = null;
  const dom = document.createElement("div");
  dom.dataset["columns"] = "";
  const contentDOM = document.createElement("div");
  dom.append(contentDOM);
  const edges: HTMLElement[] = [];

  const show = () => {
    const own = held?.drawn ?? ownWidths(now);
    const tracks = own?.map(trackOf).join(" ");
    if (tracks) contentDOM.style.setProperty("--widths", tracks);
    else contentDOM.style.removeProperty("--widths");
    while (edges.length >= now.childCount) edges.pop()!.remove();
    while (edges.length < now.childCount - 1) edges.push(edgeAt(edges.length));
    dom.dataset["columns"] = holdsBoxes(now) ? "boxes" : "";
    dom.style.setProperty("--gaps", String(edges.length));
    const widths = held?.drawn ?? widthsOf(now);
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
    glideWidths(dom, letGo);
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
      for (const each of [contentDOM, ...edges]) settled(each);
      const from = widthsOf(now);
      const column = contentDOM.children[index]!.getBoundingClientRect();
      const { columnGap } = getComputedStyle(contentDOM);
      const isOnGrid = getComputedStyle(dom).getPropertyValue("--on-grid").trim() === "1";
      const width = column.width + (isOnGrid ? Number.parseFloat(columnGap) : 0);
      const part = width / from[index]!;
      held = { edge, index, x: event.clientX, part, from, drawn: from, widths: from };
      window.addEventListener("keydown", cancel, { capture: true });
    });
    edge.addEventListener("pointermove", (event) => {
      if (!held) return;
      const { from, x, part } = held;
      const to = from[index]! + (event.clientX - x) / part;
      held.drawn = withEdgeMoved(from, index, to);
      held.widths = withEdgeMoved(from, index, Math.round(to));
      show();
    });
    edge.addEventListener("pointerup", () => {
      if (!held) return;
      const { widths } = held;
      glideWidths(dom, () => {
        letGo();
        keep(widthsLike(widths));
      });
    });
    edge.addEventListener("pointercancel", letGo);
    edge.addEventListener("dblclick", () => {
      if (view.editable) glideWidths(dom, () => keep(null));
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
    // How wide the columns are drawn is written on the box around them.
    ignoreMutation: ({ type, target }) =>
      type !== "selection" &&
      (!contentDOM.contains(target) || (type === "attributes" && target === contentDOM)),
  };
};

const sameWidths = (one: Node, other: Node): boolean =>
  String(ownWidths(one)) === String(ownWidths(other));
