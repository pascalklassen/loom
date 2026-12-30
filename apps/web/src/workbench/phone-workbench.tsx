// The workbench below `md` (docs/STYLEGUIDE.md, Small screens): no docking and
// no sidebar. Files, Changes or Search fill the page as a list; a file or a diff
// opened from it takes the page, and Back returns to the list. The chat Ask Claude opens
// covers both. The address says which:
// the tab it names, unless it names a section, else the list. Nothing drags;
// menus do what drags do. The layout the server keeps is left alone, for a wide
// screen.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { tabChipOf } from "../chats/context-drop.ts";
import { useEditorStatus } from "../code/editor-status.ts";
import { checkoutOf, fileModelPath } from "../files/files-query.ts";
import { useMarkdownView } from "../files/markdown-tab.tsx";
import { saidBy } from "../code/selection-link.ts";
import type { CodeSearch } from "../search.ts";
import { addToAgentContext } from "./agent-context.ts";
import { ChatBeside } from "./chat-beside.tsx";
import { useCloseTabOf } from "./close-tabs.tsx";
import { CodeActions } from "./code-actions.tsx";
import { copyFileLink } from "./file-link.ts";
import { useLinesAsked } from "./lines-asked.ts";
import { editsFile, showsFile, tabParams, type CodeParams, panelTitle } from "./panel-kinds.ts";
import { panelComponents } from "./panels.tsx";
import type { CodePlace } from "./place.ts";
import { useRightSidebar, type SideSection } from "./right-sidebar-store.ts";
import { sectionAt, SideSections } from "./side-sections.tsx";
import { StatusBar } from "./status-bar.tsx";

export function PhoneWorkbench({
  place,
  tab,
  lines,
  rewritten,
  panel,
  chat,
}: { place: CodePlace } & CodeSearch) {
  useLinesAsked(place, { tab, lines, rewritten }, (_params, model) =>
    useMarkdownView.getState().setSource(model, true),
  );
  return (
    <div className="relative h-full min-h-0">
      {/* A chat covers it and leaves it as it is, so that Back is at the same place. */}
      <div inert={chat !== undefined} className="isolate h-full min-h-0">
        <ListOrFile place={place} tab={tab} panel={panel} chat={chat} />
      </div>
      {chat && <ChatBeside place={place} chat={chat} />}
    </div>
  );
}

function ListOrFile({ place, tab, panel, chat }: { place: CodePlace } & CodeSearch) {
  const navigate = useNavigate();
  const kept = useRightSidebar((state) => state.section);
  const params = tab && !panel ? tabParams(tab) : undefined;

  /** Shows the list at a section; `replace` when Back should not return to what showed. */
  const show = (section: SideSection, replace = false) => {
    useRightSidebar.setState({ section });
    void navigate({ to: ".", search: { panel: section }, replace });
  };

  if (!params) {
    return (
      <section aria-label={t("things.code")} className="h-full min-h-0">
        <SideSections section={sectionAt(place, panel ?? kept)} show={(next) => show(next, true)} />
      </section>
    );
  }
  const Tab = panelComponents[params.kind];
  return (
    <section aria-label={t("things.code")} className="flex h-full min-h-0 flex-col">
      <CodeActions place={place} tab={tab} chatShown={chat !== undefined}>
        <FileMenu place={place} params={params} closed={() => show(sectionAt(place, kept), true)} />
      </CodeActions>
      <div key={tab} className="min-h-0 flex-1 overflow-auto">
        <Tab params={params} />
      </div>
      <StatusBar place={place} showChanges={() => show("changes")} />
    </section>
  );
}

/**
 * The open file's menu: what dragging its tab does on a wide screen (onto the
 * message box), and Close, which asks first when the file has a Draft. Back
 * leaves a Draft waiting.
 */
function FileMenu({
  place,
  params,
  closed,
}: {
  place: CodePlace;
  params: CodeParams;
  /** Its file may go: the list takes its place. */
  closed: () => void;
}) {
  const queryClient = useQueryClient();
  const closeTabOf = useCloseTabOf();
  const about = t("shell.moreFor", { title: panelTitle(params) });
  const chip = tabChipOf(params, queryClient, place.workspaceId);
  const router = useRouter();
  const path = showsFile(params.kind) ? params.path : undefined;
  const checkout = checkoutOf(place);
  const model = checkout && path ? fileModelPath(checkout, path) : null;
  // No finger brings up the editor's own menu, so this one has the selected lines too.
  const selected = useEditorStatus(model)?.lines;
  const close = async () => {
    if (await closeTabOf(editsFile(params.kind) ? (params.path ?? null) : null)) closed();
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={about}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label={about}>
        {path && (
          <>
            <DropdownMenuItem onSelect={() => copyFileLink(router, place, { path, lines: null })}>
              {t("shell.copyLink")}
            </DropdownMenuItem>
            {model && selected && (
              <DropdownMenuItem
                onSelect={() =>
                  copyFileLink(router, place, {
                    path,
                    lines: { from: selected.start, to: selected.end },
                    words: saidBy(model, selected),
                  })
                }
              >
                {t("code.linkSelection")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
          </>
        )}
        {chip && (
          <>
            <DropdownMenuItem onSelect={() => addToAgentContext([chip])}>
              {t("files.addToContext")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={() => void close()}>{t("common.close")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
