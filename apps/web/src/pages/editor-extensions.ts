// What the editor of a Page adds to the kinds of block it shares with the server
// (`pageBlocks` in @loom/pages): how it draws some of them, and what helps the
// person write. A block with a view of its own is replaced in `drawn`, by its name.

import type { LinesSaid } from "@loom/contract";
import { newRowLabel } from "@loom/databases";
import { t } from "@loom/language";
import {
  customBlockAsHtml,
  customBlockIn,
  linkAttributes,
  linkBlocks,
  linkTargetOf,
  newRowAsHtml,
  newRowIn,
  pageBlocks,
  pageCollab,
  viewAsHtml,
  viewIn,
  type NewRowAttrs,
  type PageSync,
} from "@loom/pages";
import {
  Extension,
  type AnyExtension,
  type Extensions,
  type Node,
  type NodeViewRenderer,
  type Mark,
} from "@tiptap/core";
import { boxName, boxStyle } from "@loom/ui/lib/page-look";
import { ListKeymap } from "@tiptap/extension-list";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import type { Node as PageNode } from "@tiptap/pm/model";
import type { QueryClient } from "@tanstack/react-query";
import { ReactNodeViewRenderer } from "@tiptap/react";
import type { AttachmentServer } from "../attachments/attachment-server.ts";
import { addingFiles } from "./adding-files.ts";
import { arrivedTint } from "./arrived-tint.ts";
import { AttachedFileView } from "./attached-file-view.tsx";
import { BlockEditing } from "./block-editing.ts";
import { CardView } from "./card-view.tsx";
import { CalloutView } from "./callout-view.tsx";
import { Clipboard } from "./clipboard.ts";
import { CodeColours } from "./code-colours.ts";
import { CodeEditing } from "./code-editing.ts";
import { CodeView } from "./code-view.tsx";
import { columnsView } from "./columns-view.ts";
import { DateInTextView } from "./date-in-text.tsx";
import { EquationTyping } from "./equation-typing.ts";
import { EquationView } from "./equation-view.tsx";
import { DiagramKeys } from "./diagram.ts";
import { EmbedView } from "./embed-view.tsx";
import { fetchingPictures } from "./fetching-pictures.ts";
import { linesSaid } from "./lines-said.ts";
import { LineBreaks } from "./line-breaks.ts";
import { LinkEditing } from "./link-editing.ts";
import { LinkingAddresses } from "./linking-addresses.ts";
import { Folds } from "./folds.ts";
import { foldTitleView, foldView } from "./fold-view.ts";
import type { PagesAround } from "./linked-pages.ts";
import { PageLinkView } from "./page-link-view.tsx";
import { PhonePanel } from "./phone-panel.ts";
import { SentBlocks } from "./sending-blocks.ts";
import { ShownTabs } from "./shown-tabs.ts";
import { lookingWordsView, styledView } from "./styled-view.ts";
import { SyncedEditing } from "./synced-editing.ts";
import { SyncedView } from "./synced-view.tsx";
import { StillUnderPointer } from "./still-under-pointer.ts";
import { SectionEditing } from "./section-editing.ts";
import { PictureView } from "./picture-view.tsx";
import { TableEditing, tableView } from "./table-editing.ts";
import { TabsView, TabView } from "./tabs-view.tsx";
import type { DatabasesAround } from "./view-choices.ts";
import { CustomBlockInTextView } from "./custom-block-in-text.tsx";
import { namingLinks } from "./naming-links.ts";
import { NewRowBlockView } from "./new-row-block.tsx";
import { ViewBlockView } from "./view-block.tsx";

/**
 * A checklist's item as Tiptap draws it, but for two things.
 *
 * Its box stands outside the text. When something else, such as an extension of
 * the browser, changes an attribute there, the item isn't read and drawn anew,
 * which would lose its mark.
 *
 * And it has no hidden copy of its text beside the box. Tiptap rewrites that
 * copy on every letter, which a phone's keyboard takes for text of its own, and then puts a suggestion that many letters too far
 * (issue 25). The box still has its `aria-label`.
 */
const checklistItem = (item: AnyExtension): AnyExtension =>
  (item as Node).extend({
    addNodeView() {
      const create = this.parent?.();
      if (!create) return null;
      return (props) => {
        const view = create(props);
        (view.dom as HTMLElement).querySelector(":scope > label > span")?.remove();
        view.ignoreMutation = ({ type, target }) =>
          type === "attributes" && !view.contentDOM!.contains(target);
        return view;
      };
    },
  });

/** Draws a block with a view of its own. */
const viewed =
  (view: NodeViewRenderer) =>
  (block: AnyExtension): AnyExtension =>
    (block as Node).extend({ addNodeView: () => view });

/** What is clicked in a picture or a file is its own: the block isn't marked by it. */
const stopEvent = ({ event }: { event: Event }): boolean =>
  !event.type.startsWith("drag") &&
  event.type !== "drop" &&
  (event.target as Element).closest?.("a, button, textarea, video, audio, [data-edge]") != null;

/**
 * All that is done in a View is its own: rows are dragged in it, and its keys are its
 * controls'. Only files dropped on it are the Page's.
 */
const stopsInView = ({ event }: { event: Event }): boolean =>
  !(event instanceof DragEvent && event.dataTransfer?.types.includes("Files"));

/** On a link and a Date themselves the keys are theirs: `Enter` opens it. */
const stopsKeys = ({ event }: { event: Event }): boolean => event instanceof KeyboardEvent;

/** Every callout is a box, which the Page's style may say how to draw. */
const calloutStyle = Object.entries(boxStyle("callouts"))
  .map(([name, value]) => `${name}:${value}`)
  .join(";");

/** By the name of the block. */
const drawn: Record<string, (block: AnyExtension) => AnyExtension> = {
  taskItem: checklistItem,
  callout: viewed(
    ReactNodeViewRenderer(CalloutView, {
      className: "callout",
      attrs: { style: calloutStyle, "data-box": boxName("callouts") },
    }),
  ),
  styled: viewed(styledView),
  looking: (words) => (words as Mark).extend({ addMarkView: () => lookingWordsView }),
  synced: viewed(ReactNodeViewRenderer(SyncedView, { className: "synced" })),
  card: viewed(ReactNodeViewRenderer(CardView, { className: "card-block" })),
  codeBlock: viewed(ReactNodeViewRenderer(CodeView, { className: "code-block" })),
  table: viewed(tableView),
  date: viewed(ReactNodeViewRenderer(DateInTextView, { as: "span", stopEvent: stopsKeys })),
  equation: viewed(ReactNodeViewRenderer(EquationView, { as: "span", stopEvent: stopsKeys })),
  equationBlock: viewed(
    ReactNodeViewRenderer(EquationView, { className: "equation-block", stopEvent: stopsKeys }),
  ),
  fold: viewed(foldView),
  foldTitle: viewed(foldTitleView),
  columns: viewed(columnsView),
  tabs: viewed(ReactNodeViewRenderer(TabsView, { className: "tabs-block" })),
  tab: viewed(ReactNodeViewRenderer(TabView, { className: "tab" })),
  picture: viewed(ReactNodeViewRenderer(PictureView, { className: "picture", stopEvent })),
  file: viewed(ReactNodeViewRenderer(AttachedFileView, { className: "attached-file", stopEvent })),
  embed: viewed(ReactNodeViewRenderer(EmbedView, { className: "attached-file", stopEvent })),
};

const linkNames = new Set(linkBlocks.map(({ name }) => name));

/** What the lines said that a link leads to, where it keeps that. */
const wordsIn = (node: PageNode) => node.attrs["words"] as LinesSaid | null | undefined;

type AroundLinks = Pick<PagesAround, "nameOf" | "addressOf">;

/** What a View of a Database is drawn as, and what it says where only words count. */
const namedView =
  ({ nameOf, addressOf }: AroundLinks) =>
  (view: AnyExtension): AnyExtension =>
    (view as Node).extend({
      addNodeView: () =>
        ReactNodeViewRenderer(ViewBlockView, {
          className: "database-block view-block",
          stopEvent: stopsInView,
        }),
      extendNodeSchema: ({ name }) =>
        name === view.name
          ? {
              leafText: (node: PageNode) =>
                t("pages.inText.viewOf", {
                  title: nameOf({ kind: "page", id: viewIn(node)!.database }),
                }),
            }
          : {},
      // Other programs get a link to its Database.
      renderHTML({ node }) {
        const to = { kind: "page" as const, id: viewIn(node)!.database };
        return ["div", viewAsHtml(node), ["a", { href: addressOf(to) }, nameOf(to)]];
      },
    });

/** The same for a button for new rows. */
const namedNewRow =
  ({ nameOf, addressOf }: AroundLinks) =>
  (button: AnyExtension): AnyExtension =>
    (button as Node).extend({
      addNodeView: () =>
        ReactNodeViewRenderer(NewRowBlockView, {
          className: "database-block new-row-block",
          stopEvent: stopsInView,
        }),
      extendNodeSchema: ({ name }) =>
        name === button.name
          ? { leafText: (node: PageNode) => labelOf(newRowIn(node)!, nameOf) }
          : {},
      renderHTML({ node }) {
        const is = newRowIn(node)!;
        const href = addressOf({ kind: "page", id: is.database });
        return ["div", newRowAsHtml(node), ["a", { href }, labelOf(is, nameOf)]];
      },
    });

const pageOf = (node: PageNode) => ({ kind: "page" as const, id: customBlockIn(node)!.block });
/** The same for a Custom block. */
const namedCustomBlock =
  ({ nameOf, addressOf }: AroundLinks) =>
  (custom: AnyExtension): AnyExtension => {
    return (custom as Node).extend({
      addNodeView: () =>
        ReactNodeViewRenderer(CustomBlockInTextView, {
          className: "database-block",
          stopEvent: stopsInView,
        }),
      extendNodeSchema: ({ name }) =>
        name === custom.name ? { leafText: (node: PageNode) => nameOf(pageOf(node)) } : {},
      renderHTML: ({ node }) => {
        const to = pageOf(node);
        return ["div", customBlockAsHtml(node), ["a", { href: addressOf(to) }, nameOf(to)]];
      },
    });
  };
const labelOf = (button: NewRowAttrs, nameOf: AroundLinks["nameOf"]) =>
  newRowLabel(button, { title: nameOf({ kind: "page", id: button.database }) });

/** What a link to something in Loom is drawn as, and what it says where only words count. */
const namedLink =
  ({ nameOf, addressOf }: AroundLinks) =>
  (link: AnyExtension): AnyExtension =>
    (link as Node).extend({
      addNodeView: () =>
        ReactNodeViewRenderer(PageLinkView, {
          as: "span",
          stopEvent: stopsKeys,
        }),
      extendNodeSchema: ({ name }) =>
        name === link.name
          ? { leafText: (node: PageNode) => nameOf(linkTargetOf(node)!, wordsIn(node)) }
          : {},
      // Copied, it leads there from other programs too.
      renderHTML: ({ node }) => {
        const to = linkTargetOf(node)!;
        const words = wordsIn(node);
        const held = linkAttributes(to, words);
        return ["a", { ...held, href: addressOf(to, words) }, nameOf(to, words)];
      },
    });

/** The kinds of block as the editor draws them, and nothing that helps to write. */
export const drawnBlocks = (around: AroundLinks): Extensions => [
  ...pageBlocks.map((block) => {
    if (linkNames.has(block.name)) return namedLink(around)(block);
    if (block.name === "view") return namedView(around)(block);
    if (block.name === "newRow") return namedNewRow(around)(block);
    if (block.name === "customBlock") return namedCustomBlock(around)(block);
    return drawn[block.name]?.(block) ?? block;
  }),
  CodeColours,
];

/** For a copy of the Page at `version` that the server knows as `client`. */
export function editorExtensions(
  version: number,
  client: string,
  {
    pageId,
    queryClient,
    around,
    databases,
    attachments,
    sync,
  }: {
    pageId: string;
    queryClient: QueryClient;
    around: PagesAround;
    databases: DatabasesAround;
    attachments: AttachmentServer;
    sync: PageSync;
  },
): Extensions {
  return [
    ...drawnBlocks(around),
    // Takes back what was typed here alone: steps from elsewhere aren't its own.
    UndoRedo,
    ListKeymap,
    Folds.configure({ pageId }),
    ShownTabs.configure({ pageId }),
    SectionEditing,
    SyncedEditing,
    BlockEditing.configure({ around: { pages: around, databases } }),
    SentBlocks.configure({ queryClient, pageId }),
    LinkEditing.configure({ around }),
    LinkingAddresses.configure({ around }),
    PhonePanel,
    Clipboard.configure({ around }),
    addingFiles(attachments, pageId),
    fetchingPictures(attachments, sync),
    namingLinks(attachments, sync),
    LineBreaks,
    EquationTyping,
    CodeEditing,
    DiagramKeys,
    TableEditing,
    StillUnderPointer,
    Placeholder.configure({
      placeholder: ({ editor }) => (editor.isEmpty ? t("pages.startWriting") : ""),
    }),
    Extension.create({
      name: "sync",
      addProseMirrorPlugins: () => [
        pageCollab(version, client),
        arrivedTint(),
        linesSaid(around.wordsOf),
      ],
    }),
  ];
}
