// A synced block as the editor draws it: its blocks as any others, and a thin line around
// them while the pointer or the caret is in there, with a button that says in how many Pages
// it stands and leads to them.

import { pageTitle } from "@loom/contract";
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
import { ClipboardCopy, RefreshCw, RefreshCwOff } from "lucide-react";
import { notText } from "../find/drawn-text.ts";
import { orpc } from "../rpc/client.ts";
import { pageLink } from "../shell/links.ts";
import { usePageOfText } from "./linked.ts";
import { PageIcon } from "./page-icon.tsx";
import { usePages } from "./pages-query.ts";
import { copySynced, stopSyncing } from "./synced-editing.ts";

export function SyncedView({ editor, node, getPos }: ReactNodeViewProps) {
  const editable = useEditorState({ editor, selector: (now) => now.editor.isEditable });
  const act = (doIt: (at: number) => void) => {
    const at = getPos();
    if (at !== undefined) doIt(at);
  };
  return (
    <NodeViewWrapper>
      {editable && (
        <Where
          id={syncedIdOf(node)!}
          onCopy={() => act((at) => copySynced(editor.view, at))}
          onStop={() => act((at) => stopSyncing(editor.view, at))}
          onClosed={() => editor.view.focus()}
        />
      )}
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

function Where({
  id,
  onCopy,
  onStop,
  onClosed,
}: {
  id: string;
  onCopy: () => void;
  onStop: () => void;
  onClosed: () => void;
}) {
  const here = usePageOfText();
  const pages = usePages() ?? [];
  // It may have come to another Page since, so it is asked for again whenever it is looked at.
  const {
    data = [],
    isStale,
    refetch,
  } = useQuery(orpc.page.withSynced.queryOptions({ input: { id } }));
  const lookAgain = () => {
    if (isStale) void refetch();
  };
  // Until the server has this Page's text with it, only this Page knows.
  const ids = new Set(here === null ? data : [here, ...data]);
  const standsIn = pages
    .filter((page) => ids.has(page.id))
    .toSorted((a, b) => pageTitle(a).localeCompare(pageTitle(b)));
  const others = standsIn.filter((page) => page.id !== here);
  return (
    <div {...notText} contentEditable={false} className="synced-where">
      <DropdownMenu modal={false} onOpenChange={(open) => open && lookAgain()}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" onPointerEnter={lookAgain}>
            <RefreshCw />
            {others.length === 0
              ? t("pages.synced.onlyHere")
              : t("pages.synced.inPages", { count: standsIn.length })}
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
            <ClipboardCopy />
            {t("pages.synced.copy")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onStop}>
            <RefreshCwOff />
            {t("pages.synced.stop")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
