// Pictures and files from this device on their way into a Page's text: picked for
// "/picture" and "/file", pasted, or dropped. Each is made ready first, which a large
// photo takes a moment for, while the person writes on; a quiet line holds its place.
// Then it stands there, and is sent from outside the text (attachments/sending.ts).

import { listed, t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { attachmentOf } from "@loom/pages";
import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { AttachmentServer } from "../attachments/attachment-server.ts";
import { NotAddedError, prepareFile } from "../attachments/prepare-file.ts";
import { blockComes, blockGoes, sendAttachment, useSending } from "../attachments/sending.ts";
import { blockAt, held, holdsBlocks, isBare, isBox, put } from "./blocks.ts";
import { columnAt, columnOf, rectAt } from "./drawn-blocks.ts";

/** Where files go: above or below the block that starts at `at`, or in its place when it has no words. */
interface Place {
  at: number;
  above: boolean;
}
/** Files being made ready. */
interface Waiting extends Place {
  key: number;
  /** The names of those that aren't there yet. */
  names: readonly string[];
}
interface Adding {
  server: AttachmentServer;
  pageId: string;
  waiting: readonly Waiting[];
}
const pluginKey = new PluginKey<Adding>("adding-files");
let lastKey = 0;

/** Has the person pick files, which go below the block the caret is in. `accept` is as for an `<input>`. */
export function pickFiles(view: EditorView, accept: string): void {
  const input = view.dom.parentElement?.querySelector<HTMLInputElement>(`[${pickerMark}]`);
  if (!input) return;
  input.accept = accept;
  input.click();
}
const pickerMark = "data-page-files";

/** The files in what is pasted or dropped. */
export const filesIn = (data: DataTransfer | null): File[] => [...(data?.files ?? [])];

/** Adds files to the text, one under the other. */
export function addFiles(view: EditorView, files: readonly File[], place?: Place): void {
  const where = place ?? placeOfCaret(view.state);
  if (!view.editable || files.length === 0 || !where) return;
  lastKey += 1;
  const waiting = { ...where, key: lastKey, names: files.map(({ name }) => name) };
  view.dispatch(view.state.tr.setMeta(pluginKey, waiting));
  void addInTurn(view, files, lastKey);
}

function placeOfCaret(state: EditorState): Place | null {
  const blocks = held(state);
  if (!blocks) return null;
  const { from, to } = blocks;
  // Under all of a quote or a callout, which stays whole.
  const $from = state.doc.resolve(from);
  for (let { depth } = $from; depth > 0; depth -= 1) {
    if (isBox($from.node(depth))) return { at: $from.before(depth), above: false };
  }
  const isOne = $from.nodeAfter!.nodeSize === to - from;
  return { at: isOne ? from : (blockAt(state.doc, to - 1) ?? from), above: false };
}

async function addInTurn(view: EditorView, files: readonly File[], key: number): Promise<void> {
  const { server, pageId } = pluginKey.getState(view.state)!;
  for (const [index, file] of files.entries()) {
    const left = files.slice(index + 1).map(({ name }) => name);
    try {
      const { type, attrs, file: ready } = await prepareFile(file);
      const waiting = view.isDestroyed ? undefined : waitingIn(view.state, key);
      if (!waiting) {
        const names = [file.name, ...left];
        toast.error(t("pages.attached.pageClosed", { names: listed(names), count: names.length }));
        return;
      }
      sendAttachment(server, attrs.id, ready, { pageId, name: attrs.name });
      const { tr } = view.state;
      const at = insert(tr, waiting, view.state.schema.nodes[type]!.create(attrs));
      view.dispatch(closeHistory(tr.setMeta(pluginKey, { key, at, above: false, names: left })));
    } catch (error) {
      if (!(error instanceof NotAddedError)) console.error(error);
      toast.error(
        error instanceof NotAddedError
          ? error.message
          : t("pages.attached.addFailed", { name: file.name }),
      );
      if (view.isDestroyed) return;
      const waiting = waitingIn(view.state, key);
      if (!waiting) return;
      view.dispatch(view.state.tr.setMeta(pluginKey, { ...waiting, names: left }));
    }
  }
}

const waitingIn = (state: EditorState, key: number): Waiting | undefined =>
  pluginKey.getState(state)?.waiting.find((each) => each.key === key);

/** Puts one in, and answers where it is. The caret stays, unless it waits where the file goes. */
function insert(tr: Transaction, { at, above }: Place, node: Node): number {
  const { selection } = tr;
  const steps = tr.steps.length;
  if (above) tr.insert(at, node);
  else {
    const block = { from: at, to: at + tr.doc.nodeAt(at)!.nodeSize };
    put(tr, block, node);
    if (selection.from < block.from || selection.to > block.to) {
      tr.setSelection(selection.map(tr.doc, tr.mapping.slice(steps)));
    } else tr.scrollIntoView();
  }
  let found = at;
  tr.doc.descendants((each, pos) => {
    if (each === node) found = pos;
  });
  return found;
}

/** The place after a change. When its block is gone, the one nearest to it. */
function moved(tr: Transaction, waiting: Waiting): Waiting {
  const { doc } = tr;
  const pos = Math.min(tr.mapping.map(waiting.at), doc.content.size);
  return { ...waiting, at: blockAt(doc, pos) ?? doc.content.size - doc.lastChild!.nodeSize };
}

/** The lines that hold a place, between two blocks. */
function placeholders({ doc }: EditorState, waiting: readonly Waiting[]): DecorationSet {
  return DecorationSet.create(
    doc,
    waiting.map(({ key, at, above, names }) => {
      const $at = doc.resolve(at);
      // Under all of the list that it may be in.
      let { depth } = $at;
      while (!holdsBlocks($at.node(depth))) depth -= 1;
      const end = depth === $at.depth ? at + $at.nodeAfter!.nodeSize : $at.after(depth + 1);
      const draw = () => {
        const line = document.createElement("div");
        line.className = "adding-files";
        line.setAttribute("role", "status");
        line.textContent =
          names.length === 1
            ? t("pages.attached.adding", { name: names[0]! })
            : t("pages.attached.addingFiles", { count: names.length });
        return line;
      };
      return Decoration.widget(above ? at : end, draw, { key: `${key}-${names.length}`, side: -1 });
    }),
  );
}

// ---------------------------------------------------------------- dropping

/** A place, and where the line that shows it is drawn. */
interface Drawn extends Place {
  top: number;
  left: number;
  right: number;
}

/** Where files dropped here go: between the two blocks nearest to it, in the same column. */
function placeAt(view: EditorView, x: number, y: number): Drawn {
  const { doc } = view.state;
  let best: Drawn = { at: 0, above: true, top: 0, left: 0, right: 0 };
  let nearest = Infinity;
  const column = columnAt(view, x, y);
  doc.descendants((block, at, parent, index) => {
    if (block.isTextblock && !holdsBlocks(parent!)) return false;
    if (!holdsBlocks(parent!) || block.type.name === "foldTitle") return true;
    const box = rectAt(view, at);
    if (!box) return false;
    if (columnOf(doc, at) !== column) return true;
    const { left, right } = box;
    const consider = (above: boolean, top: number) => {
      const away = Math.abs(top - y);
      if (away < nearest) [best, nearest] = [{ at, above, top, left, right }, away];
    };
    // A line without words is taken by the file.
    const isFirst = index === (parent!.type.name === "fold" ? 1 : 0);
    if (isFirst && !isBare(block)) consider(true, box.top - 4);
    consider(false, box.bottom + 4);
    // On into columns, tabs and sections, and not into a list.
    return ["columns", "tabs"].includes(block.type.name) || holdsBlocks(block);
  });
  return best;
}

const hasFiles = (event: DragEvent): boolean =>
  event.dataTransfer?.types.includes("Files") === true;

/** Beside the text a dropped file does nothing, where the browser would leave Loom to show it. */
function leaveAlone(event: DragEvent): void {
  if (event.defaultPrevented || !hasFiles(event)) return;
  event.preventDefault();
  if (event.type === "dragover") event.dataTransfer!.dropEffect = "none";
}

/** The line in ink that shows where dropped files land. */
class Landing {
  readonly #line = document.createElement("div");

  constructor(readonly view: EditorView) {
    this.#line.className = "file-landing";
    this.#line.dataset.slot = "file-landing";
    this.hide();
    view.dom.parentElement?.append(this.#line);
  }

  show(x: number, y: number): void {
    const { top, left, right } = placeAt(this.view, x, y);
    this.#line.hidden = false;
    const around = this.#line.offsetParent!.getBoundingClientRect();
    this.#line.style.top = `${top - around.top}px`;
    this.#line.style.left = `${left - around.left}px`;
    this.#line.style.width = `${right - left}px`;
  }

  hide(): void {
    this.#line.hidden = true;
  }

  remove(): void {
    this.#line.remove();
  }
}

/** Those of the files that are on their way from this device that stand in the text, with their names. */
function sentFrom(doc: Node): Map<string, string> {
  const found = new Map<string, string>();
  const { files } = useSending.getState();
  if (Object.keys(files).length === 0) return found;
  doc.descendants((block) => {
    const file = attachmentOf(block);
    if (file && files[file.id]) found.set(file.id, file.name);
  });
  return found;
}

/** What goes out of the text needs no sending, until it is back. */
function follow(server: AttachmentServer, pageId: string, before: Node | null, now: Node): void {
  if (before === now) return;
  const there = sentFrom(now);
  for (const [id, name] of there) blockComes(server, id, { pageId, name });
  if (!before) return;
  for (const id of sentFrom(before).keys()) if (!there.has(id)) blockGoes(id, pageId);
}

/** The way files come from this device into the text of this Page, sent to `server`. */
export const addingFiles = (server: AttachmentServer, pageId: string) =>
  Extension.create({
    name: "addingFiles",
    // Before the clipboard, which takes every drop and paste as words.
    priority: 1100,
    addProseMirrorPlugins() {
      let landing: Landing | null = null;
      return [
        new Plugin<Adding>({
          key: pluginKey,
          state: {
            init: () => ({ server, pageId, waiting: [] }),
            apply(tr, before) {
              const told = tr.getMeta(pluginKey) as Waiting | undefined;
              let { waiting } = before;
              if (tr.docChanged) waiting = waiting.map((each) => moved(tr, each));
              if (told) {
                waiting = waiting.filter(({ key }) => key !== told.key);
                if (told.names.length > 0) waiting = [...waiting, told];
              }
              return waiting === before.waiting ? before : { ...before, waiting };
            },
          },
          props: {
            decorations: (state) => {
              const { waiting } = pluginKey.getState(state)!;
              return waiting.length > 0 ? placeholders(state, waiting) : null;
            },
            handleDOMEvents: {
              dragover(view, event) {
                if (!hasFiles(event) || !view.editable) return false;
                event.preventDefault();
                event.dataTransfer!.dropEffect = "copy";
                landing?.show(event.clientX, event.clientY);
                return true;
              },
              dragleave(view, event) {
                if (!view.dom.contains(event.relatedTarget as HTMLElement | null)) landing?.hide();
                return false;
              },
              drop(view, event) {
                landing?.hide();
                const files = filesIn(event.dataTransfer);
                if (files.length === 0) return false;
                event.preventDefault();
                const { at, above } = placeAt(view, event.clientX, event.clientY);
                addFiles(view, files, { at, above });
                return true;
              },
            },
          },
          view(view) {
            const picker = document.createElement("input");
            picker.type = "file";
            picker.multiple = true;
            picker.hidden = true;
            picker.setAttribute(pickerMark, "");
            picker.addEventListener("change", () => {
              addFiles(view, [...(picker.files ?? [])]);
              picker.value = "";
            });
            view.dom.parentElement?.append(picker);
            landing = new Landing(view);
            follow(server, pageId, null, view.state.doc);
            window.addEventListener("dragover", leaveAlone);
            window.addEventListener("drop", leaveAlone);
            return {
              update: ({ state }, before) => follow(server, pageId, before.doc, state.doc),
              destroy() {
                window.removeEventListener("dragover", leaveAlone);
                window.removeEventListener("drop", leaveAlone);
                picker.remove();
                landing?.remove();
              },
            };
          },
        }),
      ];
    },
  });
