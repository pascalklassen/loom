// A section as the editor draws it: a sign that opens and shuts it, beside its title with
// its blocks under that. Shut, page.css leaves the title alone in sight.

import { t } from "@loom/language";
import { headingLevelOf } from "@loom/pages";
import { resize, settled } from "@loom/ui/lib/motion";
import type { NodeViewRenderer } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import type { Decoration } from "@tiptap/pm/view";
import { fold } from "./folds.ts";

const isOpenBy = (decorations: readonly Decoration[]): boolean =>
  decorations.some((each) => "data-open" in ((each as { type?: Drawn }).type?.attrs ?? {}));
interface Drawn {
  attrs?: Record<string, string>;
}

const chevron =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

export const foldView: NodeViewRenderer = ({ node, view, getPos, decorations }) => {
  const dom = document.createElement("div");
  dom.className = "fold";
  const sign = document.createElement("button");
  sign.type = "button";
  sign.contentEditable = "false";
  sign.className = "fold-sign";
  sign.innerHTML = chevron;
  const contentDOM = document.createElement("div");
  contentDOM.className = "fold-inside";
  dom.append(sign, contentDOM);

  let open = false;
  let moving: Animation | null = null;
  /** Lets the room under the title grow or shrink to what it will be once this change is drawn. */
  const move = () => {
    const { height: was } = contentDOM.getBoundingClientRect();
    queueMicrotask(() => {
      settled(contentDOM);
      delete dom.dataset["shuts"];
      const { height: is } = contentDOM.getBoundingClientRect();
      const now = (moving = resize(contentDOM, "height", [was, is]));
      if (!now || open) return;
      // What it held stays in sight until it is shut.
      dom.dataset["shuts"] = "";
      for (const end of ["finish", "cancel"]) {
        now.addEventListener(end, () => {
          if (moving === now) delete dom.dataset["shuts"];
        });
      }
    });
  };
  const show = (now: Node, drawn: readonly Decoration[]) => {
    const level = headingLevelOf(now.firstChild!);
    if (level === null) delete dom.dataset["level"];
    else dom.dataset["level"] = String(level);
    const wasOpen = open;
    open = isOpenBy(drawn);
    if (dom.isConnected && open !== wasOpen) move();
    sign.setAttribute("aria-expanded", String(open));
    sign.setAttribute(
      "aria-label",
      now.firstChild!.textContent.trim() || t("pages.block.untitledSection"),
    );
  };
  show(node, decorations as readonly Decoration[]);

  const turn = (to: boolean) => {
    const at = getPos();
    if (at !== undefined && to !== open) fold(view, at, to);
  };
  // The caret stays where it is, and a phone's keyboard as it was.
  sign.addEventListener("mousedown", (event) => event.preventDefault());
  sign.addEventListener("click", () => turn(!open));
  // What is about to be shown in it, by Find in Loom or the browser's own.
  contentDOM.addEventListener("beforematch", () => turn(true));

  return {
    dom,
    contentDOM,
    update(now, drawn) {
      if (now.type !== node.type) return false;
      show(now, drawn);
      return true;
    },
    stopEvent: (event) => sign.contains(event.target as globalThis.Node),
    ignoreMutation: (mutation) =>
      mutation.type !== "selection" && !contentDOM.contains(mutation.target),
  };
};

/** Its title says so while it has no words. One as large as a heading is one. */
export const foldTitleView: NodeViewRenderer = ({ node }) => {
  const level = headingLevelOf(node);
  const dom = document.createElement(level === null ? "p" : `h${level}`);
  // The Page's title is the one of the first level.
  if (level !== null) dom.ariaLevel = String(level + 1);
  dom.className = "fold-title";
  dom.dataset["placeholder"] = t("pages.block.untitledSection");
  const named = (now: Node) => {
    if (level !== null && now.content.size === 0) dom.ariaLabel = dom.dataset["placeholder"]!;
    else dom.removeAttribute("aria-label");
  };
  named(node);
  return {
    dom,
    contentDOM: dom,
    update(now) {
      if (now.type !== node.type || headingLevelOf(now) !== level) return false;
      named(now);
      return true;
    },
  };
};
