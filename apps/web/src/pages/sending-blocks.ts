// Blocks that leave a Page's text: they become a Page inside it, with a link to that in
// their place, a table becomes a Database there, or they go to the end of another Page. The
// server takes them out here and puts them in there at once, so no fault on the way loses
// them or leaves them in both. That makes it no typing of the editor's own to take back, so
// `Ctrl+Z` right after it asks the server, as "Undo" in the line that says it does.

import { pageTitle, type Page, type PageSendBlocks } from "@loom/contract";
import { t } from "@loom/language";
import { linkNode, type PageSync } from "@loom/pages";
import { toast } from "@loom/ui/components/sonner";
import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { MutationObserver, type QueryClient } from "@tanstack/react-query";
import { createContext } from "react";
import { atOnce } from "../databases/database-query.ts";
import { goBack, remember, wayBackFrom } from "../databases/ways-back.ts";
import { sayWithReason } from "../failure.ts";
import { orpc } from "../rpc/client.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { askedFor } from "./arrived-tint.ts";
import { grip, grippedIn, setAside } from "./block-editing.ts";
import { asPage } from "./blocks-as-page.ts";
import { held, leaveInPlace, nodesOf, remove, type Held } from "./blocks.ts";
import { whyNoNewPage } from "./linked-pages.ts";
import { pagesQuery } from "./pages-query.ts";

export interface SendingBlocks {
  /** Why they can't become a Page inside this one now, or null. */
  whyNoPage: () => string | null;
  /** Makes them a Page inside this one. */
  toNewPage: (view: EditorView, blocks: Held) => void;
  /** Makes a table a Database inside this one, with a View of it in its place. */
  toDatabase: (view: EditorView, table: Held) => void;
  /** Asks which Page they go to (send-blocks-dialog.tsx). */
  askWhere: (view: EditorView, blocks: Held) => void;
  /** Takes those that were asked about to the end of this Page. */
  toPage: (view: EditorView, to: Page) => void;
}
/** Null where a text is only shown. */
export const SendingBlocksContext = createContext<SendingBlocks | null>(null);

/** What goes, where to, and what is said once it is there. `tr` takes the blocks out of the text. */
type Sending = (
  tr: Transaction,
  blocks: Held,
) => { text: readonly Node[]; to: PageSendBlocks["to"]; done: string };

/** For the Page that `sync` keeps the same as the server's. */
export function sendingBlocks(
  queryClient: QueryClient,
  pageId: string,
  sync: PageSync,
): SendingBlocks {
  const send = async (view: EditorView, by: SentBy, failing: Failing): Promise<void> => {
    try {
      const sent = await sendOnce(view, sync, by, failing);
      if (!sent) return;
      const { changes, done, withPages } = sent;
      const way = wayBackFrom(queryClient, changes, { withPages });
      const act = remember(queryClient, pageId, Promise.resolve(way));
      act.saidBy(toast(done, { action: { label: t("common.undo"), onClick: act.undo } }));
      if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, true));
    } catch (error) {
      sayWithReason(t(failing), error);
    } finally {
      if (!view.isDestroyed && grippedIn(view.state)?.by === "leaving") grip(view, null);
    }
  };
  const sendBlocks = (view: EditorView, sending: Sending) => {
    const calling = new MutationObserver(queryClient, orpc.page.sendBlocks.mutationOptions(atOnce));
    const by: SentBy = async (blocks, base) => {
      const { tr } = view.state;
      const { text, to, done } = sending(tr, blocks);
      const { accepted, changes } = await calling.mutate({
        pageId,
        ...base,
        steps: tr.steps.map((step) => step.toJSON() as { stepType: string }),
        blocks: { type: "doc", content: text.map((node) => node.toJSON() as unknown) },
        to,
      });
      return { accepted, changes, done, withPages: "newPage" in to };
    };
    void send(view, by, "pages.failed.sendBlocks");
  };
  return {
    whyNoPage: () =>
      whyNoNewPage(
        queryClient.getQueryData(workspacesQuery.queryKey) ?? [],
        queryClient.getQueryData(pagesQuery.queryKey)?.find(({ id }) => id === pageId),
      ),
    toNewPage(view, blocks) {
      setAside(view, blocks, "leaving");
      const newPage = globalThis.crypto.randomUUID();
      sendBlocks(view, (tr, now) => {
        const { title, text } = asPage(nodesOf(tr.doc, now));
        leaveInPlace(tr, now, linkNode(tr.doc.type.schema, { kind: "page", id: newPage }));
        const done = t("pages.sent.madePage", { title: pageTitle({ title }) });
        return { text, to: { newPage, title }, done };
      });
    },
    toDatabase(view, table) {
      setAside(view, table, "leaving");
      const making = new MutationObserver(
        queryClient,
        orpc.database.fromTable.mutationOptions(atOnce),
      );
      const by: SentBy = async ({ from }, base) => {
        const { title, ...made } = await making.mutate({ pageId, ...base, at: from });
        const done = t("pages.sent.madeDatabase", { title: pageTitle({ title }) });
        return { ...made, done, withPages: true };
      };
      void send(view, by, "pages.failed.toDatabase");
    },
    askWhere: (view, blocks) => setAside(view, blocks, "where"),
    toPage(view, { id, title }) {
      const asked = grippedIn(view.state);
      if (!asked) return;
      grip(view, { at: asked.at, by: "leaving" });
      sendBlocks(view, (tr, now) => {
        const text = nodesOf(tr.doc, now);
        remove(tr, now);
        const done = t("pages.sent.moved", { title: pageTitle({ title }) });
        return { text, to: { pageId: id }, done };
      });
    },
  };
}

/** Has the server take these blocks out of the text as it is at `base`; `withPages` says that it made Pages. */
type SentBy = (
  blocks: Held,
  base: NonNullable<PageSync["asSent"]>,
) => Promise<{ accepted: boolean; changes: number[]; done: string; withPages: boolean }>;

/** What is said when nothing left. */
type Failing = "pages.failed.sendBlocks" | "pages.failed.toDatabase";

function failed(failing: Failing, why: string): null {
  toast.error(t(failing), { description: why });
  return null;
}

/** So often it is tried while others write in the text, and with this long between. */
const tries = 10;
const betweenMs = 100;

/**
 * Sends the blocks that are set aside, as they are once the server has all that was typed.
 * Null when they are gone by then, or the text never came to rest, which the person is told.
 */
async function sendOnce(
  view: EditorView,
  sync: PageSync,
  by: SentBy,
  failing: Failing,
): Promise<Awaited<ReturnType<SentBy>> | null> {
  for (let nth = 0; nth < tries; nth += 1) {
    if (!(await sync.sent())) return failed(failing, t("templates.lastNotSent"));
    if (view.isDestroyed) return null;
    const { state } = view;
    const base = sync.asSent;
    const blocks = held(state, grippedIn(state)?.at);
    if (grippedIn(state)?.by !== "leaving" || !blocks) return null;
    if (base) {
      // The person did this, so what arrives needs no tint.
      askedFor(view, true);
      try {
        const sent = await by(blocks, base);
        if (sent.accepted) return sent;
      } catch (error) {
        if (!view.isDestroyed) askedFor(view, false);
        throw error;
      }
      if (!view.isDestroyed) askedFor(view, false);
    }
    // What others wrote is on its way here.
    await new Promise((resolve) => setTimeout(resolve, betweenMs));
  }
  return failed(failing, t("pages.sent.othersWrite"));
}

// ---------------------------------------------------------------- taking it back

/** Whether blocks left last: nothing was changed here since, so `Ctrl+Z` means that. */
const key = new PluginKey<boolean>("blocks-sent");
const leftLast = (state: EditorState): boolean => key.getState(state) ?? false;

export const SentBlocks = Extension.create<{ queryClient: QueryClient | null; pageId: string }>({
  name: "sentBlocks",
  // Before what takes back typing.
  priority: 1100,
  addOptions: () => ({ queryClient: null, pageId: "" }),
  addKeyboardShortcuts() {
    const { queryClient, pageId } = this.options;
    return {
      "Mod-z": ({ editor: { state, view } }) => {
        if (!queryClient || !leftLast(state)) return false;
        view.dispatch(state.tr.setMeta(key, false));
        goBack(queryClient, pageId, false);
        return true;
      },
    };
  },
  addProseMirrorPlugins: () => [
    new Plugin<boolean>({
      key,
      state: {
        init: () => false,
        apply(tr, before) {
          const told = tr.getMeta(key) as boolean | undefined;
          if (told !== undefined) return told;
          // What arrives from elsewhere is nothing the person did.
          return before && (!tr.docChanged || tr.getMeta("addToHistory") === false);
        },
      },
    }),
  ],
});
