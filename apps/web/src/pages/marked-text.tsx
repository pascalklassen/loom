// What a Page says, only to read, with what a change added and removed marked: an
// old Version, and what Claude changed as its chat shows it. `PageOfTextContext` says
// which Page it is.

import { t } from "@loom/language";
import { changedWords, headingLevelOf, type MarkedDoc } from "@loom/pages";
import { cn } from "@loom/ui/lib/class-names";
import { Extension, type AnyExtension, type Mark } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { use, useRef, useState } from "react";
import { AllProjectsContext } from "../chats/all-projects.tsx";
import { asksFirst, outsideAddress } from "../outside-address.ts";
import { drawnBlocks } from "./editor-extensions.ts";
import { FileCard } from "./file-card.tsx";
import { Folds } from "./folds.ts";
import { LinkCard } from "./link-card.tsx";
import { usePageOfText } from "./linked.ts";
import { pagesLinked } from "./linked-pages.ts";

/** Blocks, as a Page draws them. What it says is fixed: another text is another one. */
export function MarkedText({
  text,
  label = t("pages.text"),
  isCompact = false,
}: {
  text: MarkedDoc;
  label?: string;
  /** In a message's size, as high as its words: in a chat, and in a feed. */
  isCompact?: boolean;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const pageId = usePageOfText();
  const across = use(AllProjectsContext);
  const [extensions] = useState(() => {
    const blocks = drawnBlocks(pagesLinked(queryClient, router, pageId));
    return [...(across ? blocks.map(askingLinks) : blocks), Folds, marking(text, isCompact)];
  });
  const editor = useEditor({
    extensions,
    content: text.doc.toJSON(),
    editable: false,
    editorProps: {
      attributes: {
        class: cn("page-text", isCompact && "page-text-compact"),
        role: "document",
        "aria-label": label,
      },
    },
  });
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div ref={frame} className="relative w-full min-w-0">
      <EditorContent editor={editor} />
      {!isCompact && <LinkCard editor={editor} frame={frame} />}
      <FileCard editor={editor} frame={frame} />
    </div>
  );
}

/** In a chat across all Projects a link asks before it opens, as those in its messages do. */
const askingLinks = (block: AnyExtension): AnyExtension =>
  block.name === "link"
    ? (block as Mark).extend({
        renderHTML({ mark, HTMLAttributes }) {
          const outside = outsideAddress(mark.attrs["href"] as string);
          return outside === null
            ? ["a", HTMLAttributes, 0]
            : ["a", { role: "link", tabindex: "0", title: outside, [asksFirst]: outside }, 0];
        },
      })
    : block;

/** A line of words, such as a title. */
export function MarkedWords({ was, is }: { was: string; is: string }) {
  return changedWords(was, is).map(({ text, kind }, at) => {
    const As = kind === "added" ? "ins" : kind === "removed" ? "del" : "span";
    return (
      <As key={at} className={kind ? "page-change" : undefined}>
        {text}
      </As>
    );
  });
}

/** Marks each change; how it looks is page.css's. In a chat every heading comes right under its title. */
function marking({ doc: marked, marks }: MarkedDoc, isCompact: boolean): Extension {
  const decorations = marks.flatMap(({ kind, from, to, block }) => {
    const look = { nodeName: kind === "added" ? "ins" : "del", class: "page-change" };
    // A diagram that changed shows its code; one that came or went whole is drawn (code-view.tsx).
    const words = Decoration.inline(from, to, look, { isChange: !block });
    return block ? [words, Decoration.node(from, to, { "data-change": kind })] : [words];
  });
  marked.descendants((node, at) => {
    if (!isCompact || headingLevelOf(node) === null) return;
    decorations.push(Decoration.node(at, at + node.nodeSize, { "aria-level": "2" }));
  });
  return Extension.create({
    name: "marking",
    addProseMirrorPlugins: () => [
      new Plugin<DecorationSet>({
        state: {
          // A copy: `create` empties the list it is given, and React may make the editor anew.
          init: (_config, { doc }) => DecorationSet.create(doc, [...decorations]),
          apply: (tr, set) => set.map(tr.mapping, tr.doc),
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ],
  });
}
