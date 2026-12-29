// The words of a message box, with the Pages mentioned in them. "@" lists Pages and
// files (mention-list.tsx): a Page stands in the sentence, a file becomes a chip, as it
// does from anywhere else.

import { pageTitle } from "@loom/contract";
import { MessageBoxField } from "@loom/ui/components/message-box";
import { splitBlock } from "@tiptap/pm/commands";
import { Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { checkoutOf, useFileTree } from "../files/files-query.ts";
import { useCheckoutReadable } from "../git/git-query.ts";
import { usePages } from "../pages/pages-query.ts";
import type { Checkout } from "../shell/links.ts";
import { useComposerStore } from "./composer-store.ts";
import { chipOfPath, type PlacedMention } from "./context-chips.ts";
import { mentionChoices, type MentionChoice } from "./mention-choices.ts";
import { MentionList } from "./mention-list.tsx";
import { filesIn } from "./message-files.ts";
import {
  closeList,
  docOf,
  finish,
  mentioningIn,
  stepOfItsOwn,
  messageParts,
  pasteWords,
  pointAt,
  sameWords,
  showWords,
  wordsIn,
} from "./message-editing.ts";

const nothing: readonly PlacedMention[] = [];

/** Where the caret is in a message box, or what is selected there. */
export type CaretPlace = { from: number; to: number };
export interface MessageCaret {
  /** Null while the focus is elsewhere. */
  place: () => CaretPlace | null;
  put: (place: CaretPlace) => void;
}

export function MessageField({
  caret,
  composerKey,
  label = "Message",
  placeholder,
  autoFocus = false,
  checkout,
  opensFiles,
  frame,
  onWrite,
  onFiles,
  onSend,
}: {
  /** Says where the caret is, and puts it there. */
  caret?: RefObject<MessageCaret | null>;
  composerKey: string;
  label?: string;
  placeholder: string;
  /** Takes the focus when it appears. */
  autoFocus?: boolean | undefined;
  /** Whose Pages come first and whose files are offered; undefined until that is known. */
  checkout: Checkout | undefined;
  /** Whether the chat opens files: without that none are offered. */
  opensFiles: boolean;
  /** The message box, which the list is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  /** The person changed the words. */
  onWrite: () => void;
  /** Files were pasted, without words. */
  onFiles: (files: readonly File[]) => void;
  /** `Enter` was pressed. Without this it starts a line, as `Shift+Enter` does. */
  onSend?: () => void;
}) {
  const text = useComposerStore((state) => state.words[composerKey] ?? "");
  const mentions = useComposerStore((state) => state.mentions[composerKey] ?? nothing);
  const setWords = useComposerStore((state) => state.setWords);
  const addChips = useComposerStore((state) => state.addChips);

  // The files are read once somebody asks for them.
  const [asked, setAsked] = useState(false);
  const pages = usePages();
  const paths = usePaths(asked && opensFiles ? checkout : undefined);
  const projectId = checkout?.projectId;
  const choicesFor = useMemo(
    () =>
      forTheSameWords((words) =>
        mentionChoices({ pages: pages ?? [], paths: paths ?? [] }, words, projectId),
      ),
    [pages, paths, projectId],
  );
  // The editor's own code asks at the moment of a key, before anything is drawn.
  const latest = useRef(choicesFor);
  useLayoutEffect(() => {
    latest.current = choicesFor;
  });

  const pick = (view: EditorView, choice: MentionChoice) => {
    if (choice.kind === "page") {
      const title = pageTitle(choice.page).replaceAll(/\s+/g, " ");
      finish(view, { id: choice.id, title });
      return;
    }
    finish(view);
    addChips(composerKey, [chipOfPath(choice.path)]);
  };

  const [parts] = useState(() => messageParts((words) => latest.current(words)));
  const editor = useEditor({
    extensions: parts,
    content: docOf({ text, mentions }),
    onUpdate: ({ editor: { state } }) => {
      const now = wordsIn(state.doc);
      onWrite();
      setWords(composerKey, now.text, now.mentions);
    },
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
        "aria-placeholder": placeholder,
        autocapitalize: "sentences",
        spellcheck: "true",
      },
      handleKeyDown: (view, event) => {
        if (event.isComposing) return false;
        const { key, shiftKey } = event;
        const mentioning = mentioningIn(view.state);
        if (mentioning && !shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const choices = latest.current(mentioning.words);
          const at = Math.min(mentioning.at, choices.length - 1);
          if (choices.length > 0) {
            if (key === "ArrowDown") pointAt(view, (at + 1) % choices.length);
            else if (key === "ArrowUp") pointAt(view, (at + choices.length - 1) % choices.length);
            else if (key === "Enter" || key === "Tab") pick(view, choices[at]!);
            else return false;
            return true;
          }
        }
        if (key !== "Enter") return false;
        // With Ctrl or Cmd it is for the form this stands in.
        const startsLine = shiftKey || (!onSend && !event.ctrlKey && !event.metaKey);
        if (startsLine) return splitBlock(view.state, (tr) => stepOfItsOwn(view, tr));
        onSend?.();
        return true;
      },
      handleDOMEvents: {
        // Esc shuts the list. Otherwise it is for what this stands in, such as a chat
        // beside a Page: the editor would claim it without a use for it.
        keydown: (view, event) => {
          if (event.key !== "Escape" || event.isComposing) return false;
          if (mentioningIn(view.state)) {
            event.preventDefault();
            closeList(view);
          }
          return true;
        },
      },
      handlePaste: (view, event) => {
        const files = event.clipboardData ? filesIn(event.clipboardData) : [];
        // A program that copies words may add a picture of them.
        if (files.length > 0 && !event.clipboardData!.getData("text/plain")) {
          onFiles(files);
          return true;
        }
        return pasteWords(view, event);
      },
      // What is dropped here is the message box's to take (context-drop.ts), never words.
      handleDrop: () => true,
      scrollMargin: 12,
    },
  });
  const mentioning = useEditorState({
    editor,
    selector: ({ editor: { state } }) => mentioningIn(state),
  });
  if (mentioning && !asked) setAsked(true);

  // Sent, put back, or written by something else than the keys here.
  useLayoutEffect(() => {
    const words = { text, mentions };
    if (!sameWords(wordsIn(editor.state.doc), words)) showWords(editor.view, words);
  }, [editor, text, mentions]);

  useImperativeHandle(
    caret,
    () => ({
      place: () => {
        const { from, to } = editor.state.selection;
        return editor.view.hasFocus() ? { from, to } : null;
      },
      put: ({ from, to }) => {
        const { state, view } = editor;
        const end = state.doc.content.size - 1;
        const selection = TextSelection.create(state.doc, Math.min(from, end), Math.min(to, end));
        view.dispatch(state.tr.setSelection(selection));
        view.focus();
      },
    }),
    [editor],
  );

  // Not Tiptap's own `focus`, which waits a frame: the next letter would be lost.
  const takeFocus = useEffectEvent(() => {
    const { state, view } = editor;
    view.dispatch(state.tr.setSelection(Selection.atEnd(state.doc)));
    view.focus();
  });
  useEffect(() => {
    if (autoFocus) takeFocus();
  }, [autoFocus]);
  const focusAsked = useComposerStore((state) => state.focusAsked === composerKey);
  const askForFocus = useComposerStore((state) => state.askForFocus);
  useEffect(() => {
    if (!focusAsked) return;
    askForFocus(null);
    takeFocus();
  }, [focusAsked, askForFocus]);

  const choices = mentioning ? choicesFor(mentioning.words) : [];
  // Until the files are read nothing says that there is no match.
  const shows = mentioning && (choices.length > 0 || (pages !== undefined && paths !== undefined));
  return (
    <>
      <MessageBoxField placeholder={text === "" ? placeholder : undefined}>
        <EditorContent editor={editor} />
      </MessageBoxField>
      {shows && (
        <MentionList
          editor={editor}
          frame={frame}
          projectId={projectId}
          opensFiles={opensFiles}
          mentioning={mentioning}
          choices={choices}
          onPoint={(at) => pointAt(editor.view, at)}
          onPick={(choice) => pick(editor.view, choice)}
        />
      )}
    </>
  );
}

const noPaths: readonly string[] = [];

/** The checkout's files; none where they can't be read, undefined until they are. */
function usePaths(checkout: Checkout | undefined): readonly string[] | undefined {
  const workspaceId = checkout?.workspaceId ?? null;
  // A Workspace's files are read once its Worktree can be; a Project's always.
  const readable = useCheckoutReadable(workspaceId) || !workspaceId;
  const files =
    checkout && readable ? checkoutOf({ projectId: checkout.projectId, workspaceId }) : null;
  const tree = useFileTree(files);
  return files && !tree.isError ? tree.data?.paths : noPaths;
}

/** One key asks several times for the same words. */
function forTheSameWords<T>(work: (words: string) => T): (words: string) => T {
  let last: { words: string; worked: T } | undefined;
  return (words) => {
    if (last?.words !== words) last = { words, worked: work(words) };
    return last.worked;
  };
}
