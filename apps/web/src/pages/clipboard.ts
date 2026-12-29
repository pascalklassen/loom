// Copying from a Page and pasting into one. What is pasted keeps its shape but not
// its looks (pasted-html.ts); what is copied reads well in a program that takes
// only text.

import { linkAddressOf } from "@loom/contract";
import { linkTargetOf, loomAddressed, webAddress } from "@loom/pages";
import { createNodeFromContent, Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Fragment, Node, Schema, Slice } from "@tiptap/pm/model";
import { Plugin, type EditorState } from "@tiptap/pm/state";
import { isInTable } from "@tiptap/pm/tables";
import type { EditorView } from "@tiptap/pm/view";
import { addFiles, filesIn } from "./adding-files.ts";
import { linkWords, selectedWords } from "./link-editing.ts";
import type { PagesAround } from "./linked-pages.ts";
import {
  addressHtml,
  cleaned,
  cleanedToLines,
  codeHtml,
  isMarkdown,
  isPictureAlone,
  isTable,
  markdownHtml,
  wordsOf,
} from "./pasted-html.ts";

// ---------------------------------------------------------------- pasting

/** The language of what was copied in a code editor, VS Code's or Loom's own. */
function copiedCode(data: DataTransfer): string | null {
  try {
    const { mode } = JSON.parse(data.getData("vscode-editor-data")) as { mode?: unknown };
    return typeof mode === "string" && mode !== "plaintext" ? mode : null;
  } catch {
    return null;
  }
}

/** The address of a website or of something in Loom, if the text is one and nothing else. */
const addressIn = (text: string): string | null =>
  /^\s*https?:\/\/\S+\s*$/i.test(text) ? webAddress(text.trim()) : null;

/** What to paste as HTML, or null for the words alone. */
function shapeOf(data: DataTransfer): string | null {
  const text = data.getData("text/plain");
  const language = copiedCode(data);
  if (language === "markdown") return markdownHtml(text);
  // A word or a line of it goes into the sentence.
  if (language) return text.includes("\n") ? codeHtml(text, language) : null;
  const html = data.getData("text/html");
  if (html) return html;
  const address = addressIn(text);
  if (address !== null) return addressHtml(address);
  return isMarkdown(text) ? markdownHtml(text) : null;
}

/** The link to `address` in what is copied, if it is to lines of a file: it holds what they said. */
function linesLinkIn(html: string, address: string, schema: Schema): Node | null {
  const to = loomAddressed(address);
  if (!html || to?.kind !== "file") return null;
  let found: Node | null = null;
  createNodeFromContent(html, schema).descendants((node) => {
    const target = node.type.name === "fileLink" ? linkTargetOf(node) : null;
    if (target && linkAddressOf(target) === linkAddressOf(to)) found ??= node;
  });
  return found;
}

/** Whether the caret is where only lines fit: in a cell, a quote or a callout. */
const takesOnlyLines = ({ selection: { $from } }: EditorState): boolean =>
  $from.depth > 1 && $from.node(-1).type.spec.content === "paragraph+";

function paste(
  view: EditorView,
  event: ClipboardEvent,
  wordsAlone: boolean,
  around: PagesAround,
): void {
  const data = event.clipboardData;
  if (!data || !view.editable) return;
  const files = filesIn(data);
  const copied = data.getData("text/html");
  // A program that copies words may add a picture of them. The words are meant then.
  if (files.length > 0 && !wordsAlone && (!copied || isPictureAlone(copied))) {
    addFiles(view, files);
    return;
  }
  const { state } = view;
  // Over words an address is where they lead.
  const words = wordsAlone ? null : selectedWords(state);
  const address = words && addressIn(data.getData("text/plain"));
  if (words && address !== null) {
    const link = linesLinkIn(cleaned(copied, around.has), address, state.schema);
    if (link && around.has(linkTargetOf(link)!)) {
      view.dispatch(closeHistory(state.tr.replaceWith(words.from, words.to, link)));
    } else linkWords(view, words, address, around);
    return;
  }
  const isCode = state.selection.$from.parent.type.spec.code;
  const html = wordsAlone || isCode ? null : shapeOf(data);
  if (html === null) {
    view.pasteText(data.getData("text/plain") || wordsOf(data.getData("text/html")), event);
  } else if (takesOnlyLines(state) && !(isInTable(state) && isTable(html))) {
    view.pasteHTML(cleanedToLines(html, around.has), event);
  } else view.pasteHTML(html, event);
}

// ---------------------------------------------------------------- copying

const inOneLine = (node: Node): string => node.textBetween(0, node.content.size, " ");

/** The lines of a block. Lists have their signs, a table a tab between its cells. */
function linesOf(node: Node): string[] {
  const { type, attrs, textContent } = node;
  const inside = () => node.children.flatMap(linesOf);
  switch (type.name) {
    case "horizontalRule":
      return ["---"];
    case "picture":
      return [(attrs["caption"] as string) || (attrs["name"] as string)];
    case "file":
      return [attrs["name"] as string];
    case "blockquote":
      return inside().map((line) => `> ${line}`);
    case "callout":
      return inside().map((line, index) => (index === 0 ? `${attrs["icon"]} ${line}` : line));
    case "table":
      return node.children.map((row) => row.children.map(inOneLine).join("\t"));
    case "tableRow":
      return [node.children.map(inOneLine).join("\t")];
    case "bulletList":
    case "orderedList":
    case "taskList":
      return node.children.flatMap((item, index) => {
        const sign =
          type.name === "orderedList"
            ? `${((attrs["start"] as number | null) ?? 1) + index}. `
            : type.name === "taskList"
              ? `- [${item.attrs["checked"] ? "x" : " "}] `
              : "- ";
        // What is in an item stands under its words.
        const indent = " ".repeat(type.name === "orderedList" ? sign.length : 2);
        return linesOf(item).map((line, at) => (at === 0 ? sign : indent) + line);
      });
    default:
      return node.isTextblock ? textContent.split("\n") : inside();
  }
}

/** What is copied, for a program that takes only text. */
function textOf({ content, openStart, openEnd }: Slice): string {
  let blocks: Fragment = content;
  // Words out of one block are only words; several items or cells stay a list or a row.
  for (let open = Math.min(openStart, openEnd); open > 0 && blocks.childCount === 1; open -= 1) {
    const { type, content: inside } = blocks.firstChild!;
    if (inside.childCount > 1 && /List$|^table/.test(type.name)) break;
    blocks = inside;
  }
  if (blocks.firstChild?.isInline) return blocks.textBetween(0, blocks.size);
  const isRows = blocks.firstChild?.type.name === "tableRow";
  return blocks.content.map((block) => linesOf(block).join("\n")).join(isRows ? "\n" : "\n\n");
}

// ---------------------------------------------------------------- the plugin

export const Clipboard = Extension.create<{ around: PagesAround }>({
  name: "clipboard",
  // Before Tiptap's own way of writing what is copied.
  priority: 1000,
  addProseMirrorPlugins() {
    const { around } = this.options;
    /** Ctrl+Shift+V was pressed: the paste it brings has no other sign of it. */
    let wordsAlone = false;
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            keydown(_view, event) {
              wordsAlone =
                event.shiftKey &&
                (event.ctrlKey || event.metaKey) &&
                event.key.toLowerCase() === "v";
              return false;
            },
            // Never left to the browser, not while a word is being composed either: it
            // would put the HTML into the page as it is, and fetch the pictures in it.
            paste(view, event) {
              event.preventDefault();
              paste(view, event, wordsAlone, around);
              wordsAlone = false;
              return true;
            },
            // Nor is a drop that ProseMirror finds no place for and would leave alone.
            drop(view, event) {
              if (view.posAtCoords({ left: event.clientX, top: event.clientY })) return false;
              event.preventDefault();
              return true;
            },
          },
          // What is dropped goes through here too.
          transformPastedHTML: (html) => cleaned(html, around.has),
          clipboardTextSerializer: textOf,
        },
      }),
    ];
  },
});
