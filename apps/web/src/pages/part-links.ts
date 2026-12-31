// Links to a block of a Page: "Copy link" in the block's menu, and going to the block that
// an address names. The server knows where that is, as the text may have changed since
// (docs/adr/0022-links-to-a-block-are-kept-beside-the-text.md).

import { linkTargetAt, type PartPlace } from "@loom/contract";
import { t } from "@loom/language";
import { findPart, wordsOfPart, type NameOf, type PageSync } from "@loom/pages";
import { toast } from "@loom/ui/components/sonner";
import { Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { MutationObserver, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRouterState, type AnyRouter } from "@tanstack/react-router";
import type { Editor } from "@tiptap/react";
import { createContext, useEffect } from "react";
import { orpc } from "../rpc/client.ts";
import { windowAddress } from "../shell/copy-link.ts";
import { copyOnceThere } from "../shell/copy-text.ts";
import { pageLink } from "../shell/links.ts";
import { stayAt } from "../shell/same-place.ts";
import { showBlock } from "./arrived-tint.ts";
import { pageScroller } from "./page-find.tsx";

/** Puts the address of the block at `at` on the clipboard. */
export type CopyPartLink = (view: EditorView, at: number) => void;
/** Null where a text is only shown. */
export const CopyPartLinkContext = createContext<CopyPartLink | null>(null);

export const partLinks =
  (
    { queryClient, router }: { queryClient: QueryClient; router: AnyRouter },
    { pageId, sync, nameOf }: { pageId: string; sync: PageSync; nameOf: NameOf },
  ): CopyPartLink =>
  (view, at) => {
    const place = { at, words: wordsOfPart(view.state.doc.nodeAt(at)!, nameOf) };
    const address = async (): Promise<string> => {
      // The server finds it in the text it has.
      if (!(await sync.sent())) throw new Error(t("templates.lastNotSent"));
      const naming = new MutationObserver(queryClient, orpc.page.namePart.mutationOptions());
      const { part } = await naming.mutate({ pageId, place });
      return windowAddress(router, pageLink({ id: pageId, part }));
    };
    copyOnceThere(address(), "link");
  };

/** Between the top of what is in sight and the block, in px. */
const over = 24;

/** Goes to the block that the window's address names in this Page, again each time it is gone to. */
export function useShownPart(editor: Editor, pageId: string, nameOf: NameOf): void {
  const queryClient = useQueryClient();
  const part = useRouterState({
    select: ({ location }) => {
      const to = linkTargetAt(location.href);
      return to?.kind === "page" && to.id === pageId ? to.part : undefined;
    },
  });
  /** Another one for each click, on the same link too. */
  // oxlint-disable-next-line no-underscore-dangle
  const step = useRouterState({ select: ({ location }) => location.state.__TSR_key });
  useEffect(() => {
    if (part === undefined) return;
    const left = new AbortController();
    // No query: it is asked anew each time, as the text changes meanwhile.
    const asking = new MutationObserver(queryClient, orpc.page.part.mutationOptions());
    void asking
      .mutate({ pageId, part })
      .then((place) => {
        if (left.signal.aborted || editor.isDestroyed) return;
        if (!goToPart(editor, place, nameOf)) toast(t("pages.link.blockGone"));
      })
      // Then it opens at its top, and says by itself that Loom can't be reached.
      .catch(() => {});
    return () => left.abort();
  }, [editor, pageId, part, step, queryClient, nameOf]);
}

/** False when the block isn't there. */
function goToPart(editor: Editor, place: PartPlace | null, nameOf: NameOf): boolean {
  const { view } = editor;
  const { doc, tr } = view.state;
  const at = place && findPart(doc, place, nameOf);
  if (at === null) return false;
  // The caret opens the sections around it. With a finger the text isn't entered: the
  // keyboard would come up over what was gone to.
  view.dispatch(tr.setSelection(Selection.near(doc.resolve(at + 1))));
  if (!matchMedia("(pointer: coarse)").matches) view.focus();
  showBlock(view, { from: at, to: at + doc.nodeAt(at)!.nodeSize });
  const scroller = pageScroller(view.dom);
  // What is over it, such as a View, may get its height only now.
  stayAt(
    scroller,
    () => {
      const element = view.isDestroyed ? null : view.nodeDOM(at);
      if (!(element instanceof HTMLElement)) return scroller.scrollTop;
      const by = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - over;
      return scroller.scrollTop + by;
    },
    { moves: true },
  );
  return true;
}
