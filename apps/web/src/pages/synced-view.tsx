// A synced block as the editor draws it: its blocks as any others, and a thin line around
// them while the pointer or the caret is in there, with a button that says in how many Pages
// it stands and leads to them. Where writing stands at the foot, the panel there has that
// instead (phone-bar.tsx): a thumb's button on the line would cover the first words.

import { pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { syncedIdOf } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  NodeViewContent,
  NodeViewWrapper,
  useEditorState,
  type ReactNodeViewProps,
} from "@tiptap/react";
import { RefreshCw, RefreshCwOff } from "lucide-react";
import { notText } from "../find/drawn-text.ts";
import { orpc } from "../rpc/client.ts";
import { pageLink } from "../shell/links.ts";
import { useWritingAtFoot } from "../shell/use-wide-screen.ts";
import { usePageOfText } from "./linked.ts";
import { PageIcon } from "./page-icon.tsx";
import { usePages } from "./pages-query.ts";
import { copySynced, stopSyncing } from "./synced-editing.ts";

export function SyncedView({ editor, node, getPos }: ReactNodeViewProps) {
  const editable = useEditorState({ editor, selector: (now) => now.editor.isEditable });
  const atFoot = useWritingAtFoot();
  const act = (doIt: (at: number) => void) => {
    const at = getPos();
    if (at !== undefined) doIt(at);
  };
  return (
    <NodeViewWrapper>
      {!atFoot && (
        <Where
          id={syncedIdOf(node)!}
          onCopy={() => act((at) => copySynced(editor.view, at))}
          onStop={editable ? () => act((at) => stopSyncing(editor.view, at)) : null}
          onClosed={() => editor.view.focus()}
        />
      )}
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

/** The Pages a synced block stands in: how many, and those besides this one. */
export function useSyncedPages(id: string): {
  count: number;
  others: Page[];
  /** It may have come to another Page since. */
  lookAgain: () => void;
} {
  const here = usePageOfText();
  const pages = usePages() ?? [];
  const {
    data = [],
    isStale,
    refetch,
  } = useQuery(orpc.page.withSynced.queryOptions({ input: { id } }));
  // Until the server has this Page's text with it, only this Page knows.
  const ids = new Set(here === null ? data : [here, ...data]);
  const standsIn = pages
    .filter((page) => ids.has(page.id))
    .toSorted((a, b) => pageTitle(a).localeCompare(pageTitle(b)));
  return {
    count: standsIn.length,
    others: standsIn.filter((page) => page.id !== here),
    lookAgain: () => {
      if (isStale) void refetch();
    },
  };
}

function Where({
  id,
  onCopy,
  onStop,
  onClosed,
}: {
  id: string;
  onCopy: () => void;
  /** Null where the text is only shown. */
  onStop: (() => void) | null;
  onClosed: () => void;
}) {
  const { count, others, lookAgain } = useSyncedPages(id);
  return (
    <div {...notText} contentEditable={false} className="synced-where">
      <DropdownMenu modal={false} onOpenChange={(open) => open && lookAgain()}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="xs" onPointerEnter={lookAgain}>
            <RefreshCw />
            {others.length === 0
              ? t("pages.synced.onlyHere")
              : t("pages.synced.inPages", { count })}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="max-w-72"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
        >
          {others.length > 0 && (
            <>
              <DropdownMenuLabel>{t("pages.synced.alsoIn")}</DropdownMenuLabel>
              {others.map((page) => (
                <DropdownMenuItem key={page.id} asChild>
                  <Link {...pageLink(page)}>
                    <PageIcon {...page} />
                    <span className="truncate">{pageTitle(page)}</span>
                  </Link>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem onSelect={onCopy}>
            <RefreshCw />
            {t("pages.synced.copy")}
          </DropdownMenuItem>
          {onStop && (
            <DropdownMenuItem onSelect={onStop}>
              <RefreshCwOff />
              {t("pages.synced.stop")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
