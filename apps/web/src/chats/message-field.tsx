// The words of a message box, with the Pages mentioned in them. "@" lists Pages and
// files (mention-list.tsx): a Page stands in the sentence, a file becomes a chip, as it
// does from anywhere else.

import { pageTitle } from "@loom/contract";
import { MessageBoxField } from "@loom/ui/components/message-box";
import { touchSized } from "@loom/ui/lib/touch";
import { splitBlock } from "@tiptap/pm/commands";
import { Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import {
  useEffect,
  useEffectEvent,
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
import { useCaretKept } from "./caret-kept.ts";
import { useComposerStore } from "./composer-store.ts";
import { chipOfPath, type PlacedMention } from "./context-chips.ts";
import { mentionChoices, type MentionChoice } from "./mention-choices.ts";
import { MentionList } from "./mention-list.tsx";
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

export function MessageField({
  ownKey,
  composerKey,
  placeholder,
  autoFocus = false,
  checkout,
  opensFiles,
  frame,
  onSend,
}: {
  /** The message box's own key, by which the caret comes to it from the one before. */
  ownKey: string;
  /** What the words are kept by: the chat's, once this has started one. */
  composerKey: string;
  placeholder: string;
  /** Takes the focus when it appears. */
  autoFocus?: boolean | undefined;
  /**
   * Whose Pages come first and whose files are offered: null for a chat across all
   * Projects, undefined until that is known.
   */
  checkout: Checkout | null | undefined;
  /** Whether the chat opens files: without that none are offered. */
  opensFiles: boolean;
  /** The message box, which the list is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  onSend: () => void;
}) {
  const text = useComposerStore((state) => state.words[composerKey] ?? "");
  const mentions = useComposerStore((state) => state.mentions[composerKey] ?? nothing);
  const setWords = useComposerStore((state) => state.setWords);
  const addChips = useComposerStore((state) => state.addChips);

  // The files are read once somebody asks for them.
  const [asked, setAsked] = useState(false);
  const pages = usePages();
  const paths = usePaths(asked && opensFiles ? checkout : undefined);
  const projectId = checkout === null ? null : checkout?.projectId;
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
      setWords(composerKey, now.text, now.mentions);
    },
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Message",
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
          if (key === "Escape") {
            closeList(view);
            return true;
          }
          if (choices.length > 0) {
            if (key === "ArrowDown") pointAt(view, (at + 1) % choices.length);
            else if (key === "ArrowUp") pointAt(view, (at + choices.length - 1) % choices.length);
            else if (key === "Enter" || key === "Tab") pick(view, choices[at]!);
            else return false;
            return true;
          }
        }
        if (key !== "Enter") return false;
        if (shiftKey) return splitBlock(view.state, (tr) => stepOfItsOwn(view, tr));
        onSend();
        return true;
      },
      handleDOMEvents: {
        // Esc is for what this stands in, such as a chat beside a Page, unless the list is
        // open. The editor would claim it without a use for it.
        keydown: (view, { key, isComposing }) =>
          key === "Escape" && !isComposing && !mentioningIn(view.state),
      },
      handlePaste: pasteWords,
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
  useCaretKept(ownKey, editor);

  // Not Tiptap's own `focus`, which waits a frame: the next letter would be lost.
  const takeFocus = useEffectEvent(() => {
    const { state, view } = editor;
    view.dispatch(state.tr.setSelection(Selection.atEnd(state.doc)));
    view.focus();
  });
  useEffect(() => {
    // It has it already where the caret came along from the box before it.
    if (autoFocus && !editor.view.hasFocus()) takeFocus();
  }, [autoFocus, editor]);
  const focusAsked = useComposerStore((state) => state.focusAsked === composerKey);
  const askForFocus = useComposerStore((state) => state.askForFocus);
  useEffect(() => {
    if (!focusAsked) return;
    askForFocus(null);
    // On a touch screen that would bring up a keyboard, over what is already written.
    if (!touchSized()) takeFocus();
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
function usePaths(checkout: Checkout | null | undefined): readonly string[] | undefined {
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
