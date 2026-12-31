// The pictures in what is pasted from a website. Loom's server fetches its own copy of
// each (attachments/attachment-server.ts); this window never asks the website. Until it
// is there, an empty box of its size stands in its place, over the link that is in the
// text already: a link stays when the picture can't be had, when Loom is closed before
// that, and on every other device in between. The person can go on to another Page
// meanwhile, as this window's copy of the text stays until the last one is there.

import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { canSplit, type Mappable } from "@tiptap/pm/transform";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { FetchedPicture } from "@loom/contract";
import { t } from "@loom/language";
import type { PageSync, PageText } from "@loom/pages";
import type { AttachmentServer } from "../attachments/attachment-server.ts";
import { holdsBlocks } from "./blocks.ts";
import type { PastedPicture } from "./pasted-html.ts";

/** A picture on its way, and the link it takes the place of. */
interface Fetching extends PastedPicture {
  key: number;
  from: number;
  to: number;
}
interface Fetches {
  server: AttachmentServer;
  sync: PageSync;
  fetching: readonly Fetching[];
  /** Whether the last step Ctrl+Z takes back is the paste, or a picture that came of it. */
  isLast: boolean;
}
/** Those that are fetched from now on, or the key of one that is over. */
type Told = { added: readonly Fetching[] } | { over: number };
const pluginKey = new PluginKey<Fetches>("fetching-pictures");
let lastKey = 0;

/** So many are asked for at a time. The server has its own limit, over all windows. */
const atOnce = 4;

/** Fetches the pictures of what has just been pasted into `before`, where a picture can stand. */
export function fetchPictures(
  view: EditorView,
  before: Node,
  pictures: readonly PastedPicture[],
): void {
  if (pictures.length === 0 || view.isDestroyed) return;
  const added = linksOf(view.state.doc, before, pictures);
  if (added.length === 0) return;
  const tr = goOnBelow(view.state.tr, added).setMeta(pluginKey, { added } satisfies Told);
  view.dispatch(asOneStep(tr));
  const left = [...added];
  const next = async (): Promise<void> => {
    for (let one = left.shift(); one; one = left.shift()) await fetchOne(view, one);
  };
  const letGo = pluginKey.getState(view.state)!.sync.hold();
  void Promise.all(Array.from({ length: atOnce }, next)).finally(letGo);
}

/** The links the pictures became, in the part of the text that isn't as it was `before`. */
function linksOf(doc: Node, before: Node, pictures: readonly PastedPicture[]): Fetching[] {
  const from = doc.content.findDiffStart(before.content);
  const to = doc.content.findDiffEnd(before.content)?.a;
  if (from === null || to === undefined) return [];
  const found: Fetching[] = [];
  const left = [...pictures];
  doc.nodesBetween(from, Math.max(from, to), (node, pos) => {
    if (!node.isText) return true;
    const next = left.findIndex((each) => isLinkTo(node, each));
    if (next === -1) return false;
    const [picture] = left.splice(0, next + 1).slice(-1);
    const own = { from: pos, to: pos + node.nodeSize };
    if (takesPicture(doc, own)) {
      lastKey += 1;
      found.push({ ...picture!, ...own, key: lastKey });
    }
    return false;
  });
  return found;
}

const isLinkTo = (node: Node | null | undefined, { href, words }: PastedPicture): boolean =>
  node?.text === words &&
  node.marks.some(({ type, attrs }) => type.name === "link" && attrs["href"] === href);

/** Whether a picture can stand where these words are: not in a cell, a quote or a callout. */
function takesPicture(doc: Node, { from }: Pick<Fetching, "from">): boolean {
  const $from = doc.resolve(from);
  const holder = $from.node(-1);
  const index = $from.indexAfter(-1);
  return holder.canReplaceWith(index, index, doc.type.schema.nodes["picture"]!);
}

/** The caret behind the last one goes on in a line below it, as it does under any picture. */
function goOnBelow(tr: Transaction, added: readonly Fetching[]): Transaction {
  const { $from, empty } = tr.selection;
  const atEnd =
    empty && holdsBlocks($from.node(-1)) && $from.parentOffset === $from.parent.content.size;
  const last = added.at(-1)!;
  if (!atEnd || tr.doc.textBetween(last.to, $from.pos).trim() !== "" || last.to < $from.start()) {
    return tr;
  }
  const below = $from.after();
  if (!tr.doc.resolve(below).nodeAfter?.isTextblock) {
    tr.insert(below, tr.doc.type.schema.nodes["paragraph"]!.create());
  }
  return tr.setSelection(Selection.near(tr.doc.resolve(below + 1)));
}

/** Has Ctrl+Z take this back together with the step before it. */
const asOneStep = (tr: Transaction): Transaction => tr.setMeta("appendedTransaction", tr);

async function fetchOne(view: EditorView, { key, href }: Fetching): Promise<void> {
  const { server, sync } = pluginKey.getState(view.state)!;
  /** The text, for as long as the picture has its place there. */
  const wanted = () => {
    const text = textNow(view, sync);
    const fetches = text && pluginKey.getState(text.state());
    const place = fetches?.fetching.find((each) => each.key === key);
    return text && fetches && place ? { text, place, isLast: fetches.isLast } : null;
  };
  if (!wanted()) return;
  const picture = await server.fetchPicture(href).catch(() => null);
  const now = wanted();
  if (!now) return;
  const tr = now.text.state().tr.setMeta(pluginKey, { over: key } satisfies Told);
  if (picture && (view.isDestroyed || view.editable)) replaceLink(tr, now.place, picture);
  // What the person did since stays a step of its own.
  now.text.dispatch(now.isLast ? asOneStep(tr) : closeHistory(tr));
}

/** The text, in its editor or, once the person has left the Page, without one. */
export const textNow = (view: EditorView, sync: PageSync): PageText | null =>
  sync.text ??
  (view.isDestroyed
    ? null
    : { state: () => view.state, dispatch: (tr: Transaction) => view.dispatch(tr) });

/** Puts the picture where the link is. The words before it and after it are lines of their own. */
function replaceLink(tr: Transaction, place: Fetching, picture: FetchedPicture): void {
  const { schema } = tr.doc.type;
  const { id, name, size, width, height } = picture;
  const caption = place.isNamed ? place.words : "";
  const node = schema.nodes["picture"]!.create({ id, name, size, width, height, caption });
  const { doc } = tr;
  const $from = doc.resolve(place.from);
  const line = $from.parent;
  const start = $from.start();
  const before = line.textBetween(0, place.from - start, undefined, "·");
  const after = line.textBetween(place.to - start, line.content.size, undefined, "·");
  // The space beside it was between it and the words.
  const from = place.from - (before.length - before.trimEnd().length);
  const to = place.to + (after.length - after.trimStart().length);
  const [hasBefore, hasAfter] = [from > start, to < $from.end()];
  const inList = $from.node(-1).type.name !== "doc";
  if (!hasBefore && !hasAfter && !inList) {
    tr.replaceWith($from.before(), $from.after(), node);
    return;
  }
  tr.delete(from, to);
  if (!hasAfter) {
    // An item of a list begins with a line, so one that was only this keeps an empty one.
    tr.insert(tr.mapping.map($from.after()), node);
  } else if (hasBefore && canSplit(tr.doc, from)) {
    tr.split(from).insert(from + 1, node);
  } else if (!inList) {
    tr.insert($from.before(), node);
  } else tr.insert(tr.mapping.map($from.after()), node);
}

/** It after a change; null when its link was removed or written into. */
function moved(each: Fetching, mapping: Mappable, doc: Node): Fetching | null {
  const from = mapping.map(each.from, 1);
  const to = mapping.map(each.to, -1);
  if (from >= to || !isLinkTo(doc.nodeAt(from), each)) return null;
  return from === each.from && to === each.to ? each : { ...each, from, to };
}

function boxOf({ width, height, words, isNamed }: Fetching): HTMLElement {
  const box = document.createElement("span");
  box.className = "picture-on-its-way";
  box.setAttribute("role", "img");
  box.setAttribute(
    "aria-label",
    isNamed ? t("pages.attached.getting", { name: words }) : t("pages.attached.gettingPicture"),
  );
  box.style.setProperty("--own-width", `${width}px`);
  box.style.aspectRatio = `${width} / ${height}`;
  return box;
}

function drawn({ doc }: EditorState, fetching: readonly Fetching[]): DecorationSet {
  return DecorationSet.create(
    doc,
    fetching.flatMap((each) => [
      Decoration.widget(each.from, () => boxOf(each), { key: `picture-${each.key}`, side: -1 }),
      Decoration.inline(each.from, each.to, { class: "link-of-picture" }),
    ]),
  );
}

/** Pictures from websites, which `server` fetches. */
export const fetchingPictures = (server: AttachmentServer, sync: PageSync) =>
  Extension.create({
    name: "fetchingPictures",
    addProseMirrorPlugins: () => [
      new Plugin<Fetches>({
        key: pluginKey,
        state: {
          init: () => ({ server, sync, fetching: [], isLast: false }),
          apply(tr, before) {
            const told = tr.getMeta(pluginKey) as Told | undefined;
            let { fetching } = before;
            if (told && "over" in told) fetching = fetching.filter(({ key }) => key !== told.over);
            // The step that adds them may add a line below, which moves none of them.
            if (tr.docChanged) {
              fetching = fetching.flatMap((each) => moved(each, tr.mapping, tr.doc) ?? []);
            }
            if (told && "added" in told) fetching = [...fetching, ...told.added];
            const isLast =
              told !== undefined ||
              (before.isLast && (!tr.docChanged || tr.getMeta("addToHistory") === false));
            return { ...before, fetching, isLast };
          },
        },
        props: {
          decorations: (state) => {
            const { fetching } = pluginKey.getState(state)!;
            return fetching.length > 0 ? drawn(state, fetching) : null;
          },
        },
      }),
    ],
  });
