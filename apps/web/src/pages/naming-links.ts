// The titles of websites whose addresses are pasted. The address is a link at once, and
// Loom's server asks the website what it calls itself (attachments/attachment-server.ts).
// The title then takes the place of the address, unless the person has changed that or
// taken the link away. It is a step of its own, so that Ctrl+Z brings the address back.

import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Mappable } from "@tiptap/pm/transform";
import type { EditorView } from "@tiptap/pm/view";
import { loomAddressed, type PageSync } from "@loom/pages";
import type { AttachmentServer } from "../attachments/attachment-server.ts";
import { textNow } from "./fetching-pictures.ts";

/** A link that still says its address. */
interface Unnamed {
  key: number;
  from: number;
  to: number;
  href: string;
}
interface Naming {
  server: AttachmentServer;
  sync: PageSync;
  unnamed: readonly Unnamed[];
  /** Whether the last step Ctrl+Z takes back is a title: those that follow go with it. */
  isLast: boolean;
}
type Told = { added: readonly Unnamed[] } | { over: number };
const pluginKey = new PluginKey<Naming>("naming-links");
let lastKey = 0;

/** A longer list of addresses is one the person wants as it is. */
const most = 20;

/** Asks for the titles of what has just been pasted into `before`: links to these addresses. */
export function nameLinks(view: EditorView, before: Node, addresses: readonly string[]): void {
  if (addresses.length === 0 || addresses.length > most || view.isDestroyed) return;
  const added = linksOf(view.state.doc, before, new Set(addresses));
  if (added.length === 0) return;
  view.dispatch(view.state.tr.setMeta(pluginKey, { added } satisfies Told));
  const letGo = pluginKey.getState(view.state)!.sync.hold();
  void Promise.all(added.map((each) => nameOne(view, each))).finally(letGo);
}

/** The links to these in the part of the text that isn't as it was `before`. */
function linksOf(doc: Node, before: Node, addresses: ReadonlySet<string>): Unnamed[] {
  const from = doc.content.findDiffStart(before.content);
  const to = doc.content.findDiffEnd(before.content)?.a;
  if (from === null || to === undefined) return [];
  const found: Unnamed[] = [];
  doc.nodesBetween(from, Math.max(from, to), (node, pos) => {
    const href = addressSaid(node);
    if (href === null || !addresses.has(href) || loomAddressed(href)) return true;
    lastKey += 1;
    found.push({ key: lastKey, from: pos, to: pos + node.nodeSize, href });
    return false;
  });
  return found;
}

/** Where a link leads that has its own address as its words. */
function addressSaid(node: Node | null | undefined): string | null {
  const link = node?.marks.find(({ type }) => type.name === "link");
  const href = (link?.attrs["href"] as string | undefined) ?? null;
  // What the clipboard says may lack the "/" that a browser puts at the end.
  return href !== null && URL.parse(node!.text ?? "")?.href === href ? href : null;
}

async function nameOne(view: EditorView, { key, href }: Unnamed): Promise<void> {
  const { server, sync } = pluginKey.getState(view.state)!;
  const title = await server.titleOf(href).catch(() => null);
  const text = textNow(view, sync);
  const naming = text && pluginKey.getState(text.state());
  const place = naming?.unnamed.find((each) => each.key === key);
  if (!text || !place) return;
  const { tr } = text.state();
  tr.setMeta(pluginKey, { over: key } satisfies Told);
  if (title !== null && (view.isDestroyed || view.editable)) {
    const { marks } = tr.doc.nodeAt(place.from)!;
    tr.replaceWith(place.from, place.to, tr.doc.type.schema.text(title, marks));
    if (naming!.isLast) tr.setMeta("appendedTransaction", tr);
    else closeHistory(tr);
  }
  text.dispatch(tr);
  // What the person types after the last one is no part of it.
  const { unnamed } = pluginKey.getState(text.state())!;
  if (tr.docChanged && unnamed.length === 0) text.dispatch(closeHistory(text.state().tr));
}

/** It after a change; null when its link was removed or written into. */
function moved(each: Unnamed, mapping: Mappable, doc: Node): Unnamed | null {
  const from = mapping.map(each.from, 1);
  const to = mapping.map(each.to, -1);
  const node = from < to ? doc.nodeAt(from) : null;
  return node?.nodeSize === to - from && addressSaid(node) === each.href
    ? { ...each, from, to }
    : null;
}

/** Titles for the addresses that are pasted, which `server` asks for. */
export const namingLinks = (server: AttachmentServer, sync: PageSync) =>
  Extension.create({
    name: "namingLinks",
    addProseMirrorPlugins: () => [
      new Plugin<Naming>({
        key: pluginKey,
        state: {
          init: () => ({ server, sync, unnamed: [], isLast: false }),
          apply(tr, before) {
            const told = tr.getMeta(pluginKey) as Told | undefined;
            let { unnamed } = before;
            if (told && "over" in told) unnamed = unnamed.filter(({ key }) => key !== told.over);
            if (tr.docChanged) {
              unnamed = unnamed.flatMap((each) => moved(each, tr.mapping, tr.doc) ?? []);
            }
            if (told && "added" in told) unnamed = [...unnamed, ...told.added];
            const isTitle = told !== undefined && "over" in told;
            const isLast = tr.docChanged
              ? isTitle || (before.isLast && tr.getMeta("addToHistory") === false)
              : before.isLast;
            return { ...before, unnamed, isLast };
          },
        },
      }),
    ],
  });
