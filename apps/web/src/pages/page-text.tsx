// A Page's text: the editor on this window's copy of it, kept the same as the
// server's by `sync`.

import type { PageSnapshot } from "@loom/contract";
import { t } from "@loom/language";
import type { PageSync } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import {
  use,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { useWritingAtFoot } from "../shell/use-wide-screen.ts";
import { AddList } from "./add-list.tsx";
import { AskToWrite } from "./ask-claude.tsx";
import { askedFor } from "./arrived-tint.ts";
import { addingIn } from "./block-editing.ts";
import { BlockGrip } from "./block-grip.tsx";
import { addBelow } from "./blocks.ts";
import { editorExtensions } from "./editor-extensions.ts";
import { FileCard } from "./file-card.tsx";
import { LinkCard } from "./link-card.tsx";
import { addressingIn, linkingIn } from "./link-editing.ts";
import { LinkList } from "./link-list.tsx";
import { PageOfTextContext } from "./linked.ts";
import { pagesAround } from "./linked-pages.ts";
import { MarkByMouse } from "./mark-by-mouse.tsx";
import { useToldOutline } from "./outline.ts";
import { PhoneBar } from "./phone-bar.tsx";
import { fieldIn, panelIn, showCaret } from "./phone-panel.ts";
import { partLinks, CopyPartLinkContext, useShownPart } from "./part-links.ts";
import { clearOf } from "./seen-of.ts";
import { SendBlocksDialog } from "./send-blocks-dialog.tsx";
import { SendingBlocksContext, sendingBlocks } from "./sending-blocks.ts";
import { SelectionBar } from "./selection-bar.tsx";
import { TableGrips } from "./table-grips.tsx";
import { LockedText, TextOf } from "./text-of.ts";
import { databasesAround } from "./view-choices.ts";

export interface PageTextHandle {
  /** Puts the caret at the start of the text, before the next key. */
  enter: () => void;
  /** Says that the person has the server write in the text, or that it won't after all. */
  askedFor: (asked: boolean) => void;
  /** What it says now. */
  doc: () => Node;
}

export function PageText({
  page,
  pageId,
  sync,
  readOnly,
  locked,
  onLeave,
  offers,
  startFrom,
  hidden = false,
  says,
  ref,
}: {
  /** The Page as the copy starts. Another one needs another `PageText`. */
  page: PageSnapshot;
  pageId: string;
  sync: PageSync;
  readOnly: boolean;
  /** It is read only because the Page is locked: what stands in it can be used. */
  locked: boolean;
  /** The person goes up out of the first line. */
  onLeave: () => void;
  /** What else the Page could become, under its first line for as long as nothing is written. */
  offers?: ReactNode;
  /** The Templates it could start from, over those. */
  startFrom?: ReactNode;
  /** It is kept the same as the server's, but not shown. */
  hidden?: boolean | undefined;
  /** Told what the text is, now and whenever it changes. */
  says?: ((doc: Node) => void) | undefined;
  ref: Ref<PageTextHandle>;
}) {
  const queryClient = useQueryClient();
  const attachments = use(AttachmentServerContext);
  const router = useRouter();
  const [around] = useState(() => pagesAround(queryClient, router, pageId));
  const [databases] = useState(() => databasesAround(queryClient, pageId));
  const [extensions] = useState(() =>
    editorExtensions(page.version, sync.client, {
      pageId,
      queryClient,
      around,
      databases,
      attachments,
      sync,
    }),
  );
  const [sending] = useState(() => sendingBlocks(queryClient, pageId, sync));
  const [copyPartLink] = useState(() =>
    partLinks({ queryClient, router }, { pageId, sync, nameOf: around.nameOf }),
  );
  const atFoot = useWritingAtFoot();
  const frame = useRef<HTMLDivElement>(null);
  const editor = useEditor({
    extensions,
    content: page.doc,
    onTransaction: ({ transaction }) => {
      if (!transaction.docChanged) return;
      sync.typed();
      says?.(transaction.doc);
    },
    editorProps: {
      attributes: {
        class: "page-text",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": t("pages.text"),
        autocapitalize: "sentences",
        spellcheck: "true",
      },
      // The caret keeps clear of the edges. Over a phone's keyboard and the list for "@"
      // there may be four lines in all, where more would send it up and down in turn.
      scrollThreshold: clearOf(() => frame.current, atFoot ? 24 : 48),
      scrollMargin: clearOf(() => frame.current, atFoot ? 32 : 64),
      handleKeyDown: (view, event) => {
        if (event.key !== "ArrowUp" || event.shiftKey || event.altKey) return false;
        // While a list is open at the caret, its keys go through it.
        if (addingIn(view.state) || linkingIn(view.state) || !onFirstLine(view)) return false;
        onLeave();
        return true;
      },
      handleClick: (view, _pos, event) => goOnBelow(view, event.clientY),
    },
  });
  useImperativeHandle(
    ref,
    () => ({
      enter: () => enterText(editor),
      askedFor: (asked) => askedFor(editor.view, asked),
      doc: () => editor.state.doc,
    }),
    [editor],
  );
  useToldOutline(editor, pageId, hidden);
  useShownPart(editor, pageId, around.nameOf);
  useEffect(() => {
    // Told, as a callout and code are drawn without their buttons then.
    if (editor.isEditable === readOnly) editor.setEditable(!readOnly);
    // Nor does a box look as if it could be ticked, also one that comes meanwhile.
    const setBoxes = () => {
      const { dom } = editor.view;
      const boxes = dom.querySelectorAll<HTMLInputElement>("li[data-checked] > label > input");
      for (const box of boxes) box.disabled = readOnly;
    };
    setBoxes();
    if (!readOnly) return;
    editor.on("transaction", setBoxes);
    return () => void editor.off("transaction", setBoxes);
  }, [editor, readOnly]);
  useEffect(() => {
    sync.attach({
      state: () => editor.state,
      dispatch: (tr) => {
        editor.view.dispatch(tr);
        setCaretAnew(editor.view);
      },
    });
  }, [editor, sync]);
  const tellFirst = useEffectEvent(() => says?.(editor.state.doc));
  useEffect(() => tellFirst(), [editor]);
  const nothingWritten = useEditorState({
    editor,
    selector: ({ editor: { state } }) =>
      state.doc.childCount === 1 &&
      state.doc.firstChild!.type.name === "paragraph" &&
      state.doc.firstChild!.content.size === 0,
  });
  // A phone's keyboard, a panel in its place and a list over it shrink the page as they
  // come up, without moving the caret into sight.
  useEffect(() => {
    const seen = frame.current!.closest("main")!;
    let height = seen.clientHeight;
    const resized = new ResizeObserver(() => {
      if (seen.clientHeight === height) return;
      height = seen.clientHeight;
      const { state, view } = editor;
      const writes = editor.isFocused || fieldIn(view) || panelIn(state) || addressingIn(state);
      if (writes) showCaret(view);
    });
    resized.observe(seen);
    return () => resized.disconnect();
  }, [editor]);
  return (
    <CopyPartLinkContext value={copyPartLink}>
      <SendingBlocksContext value={sending}>
        {/* As wide as the column with the room beside it, where the grip is. */}
        <div ref={frame} hidden={hidden} className="relative sm:-mx-14 sm:px-14">
          <PageOfTextContext value={pageId}>
            <TextOf value={pageId}>
              <LockedText value={locked}>
                <EditorContent editor={editor} />
              </LockedText>
            </TextOf>
            <FileCard editor={editor} frame={frame} />
          </PageOfTextContext>
          {!readOnly && (
            <>
              {nothingWritten && (
                // Under the first line and as wide, until the first letter.
                <div className="absolute inset-x-0 top-9 -ml-2.5 flex flex-wrap gap-y-1.5 sm:inset-x-14 touch:-ml-4">
                  {startFrom}
                  <AskToWrite />
                  {offers}
                </div>
              )}
              <AddList
                editor={editor}
                frame={frame}
                pageId={pageId}
                around={{ pages: around, databases }}
                atFoot={atFoot}
              />
              <LinkList
                editor={editor}
                frame={frame}
                pageId={pageId}
                around={around}
                atFoot={atFoot}
              />
              {atFoot ? (
                <PageOfTextContext value={pageId}>
                  <PhoneBar editor={editor} around={around} />
                </PageOfTextContext>
              ) : (
                <SelectionBar editor={editor} frame={frame} around={around} />
              )}
              <LinkCard editor={editor} frame={frame} around={around} />
              <BlockGrip editor={editor} frame={frame} />
              <TableGrips editor={editor} frame={frame} />
              {!hidden && <MarkByMouse editor={editor} frame={frame} />}
              <SendBlocksDialog editor={editor} pageId={pageId} />
            </>
          )}
        </div>
      </SendingBlocksContext>
    </CopyPartLinkContext>
  );
}

/**
 * A click below the last block starts a line there, when that block is one the
 * caret would stay in: a table, code, a callout.
 */
function goOnBelow(view: EditorView, y: number): boolean {
  const { doc, tr } = view.state;
  const last = doc.lastChild!;
  const goesOn = (last.isTextblock && !last.type.spec.code) || last.type.isInGroup("list");
  if (!view.editable || goesOn) return false;
  if (y <= view.dom.lastElementChild!.getBoundingClientRect().bottom) return false;
  addBelow(tr, doc.content.size - last.nodeSize);
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Whether the caret is in the first line of the text. */
function onFirstLine(view: EditorView): boolean {
  const { selection, doc } = view.state;
  return (
    selection.empty &&
    selection.$head.sameParent(Selection.atStart(doc).$head) &&
    view.endOfTextblock("up")
  );
}

/**
 * Chrome types into what was put over the empty line the caret is in, though it says the
 * caret is still in that line, until the caret is put there once more.
 */
function setCaretAnew({ dom, state: { selection } }: EditorView): void {
  if (!selection.empty || selection.$head.parent.content.size > 0) return;
  const caret = dom.ownerDocument.getSelection();
  if (caret && dom.contains(caret.focusNode)) caret.collapse(caret.focusNode, caret.focusOffset);
}

/** Not Tiptap's own `focus`, which waits a frame: the next letter would be lost. */
function enterText(editor: Editor): void {
  const { state, view } = editor;
  view.dispatch(state.tr.setSelection(Selection.atStart(state.doc)).scrollIntoView());
  view.focus();
}
