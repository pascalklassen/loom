// A Page's "…" at the top bar's end: about the Page itself. Its row in the
// sidebar offers the same but Find, "Save as Template", its history and what the top bar has no room for on
// a phone, with its place among the others.

import {
  databaseOf,
  insideOf,
  isTemplate,
  pageTitle,
  workspaceStateFacts,
  type Page,
} from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { useContext, useState } from "react";
import { staysNow } from "../databases/new-rows.ts";
import { exportItem } from "../export/export-store.ts";
import { importItem } from "../import/import-store.ts";
import { useFindItem } from "../find/use-find-item.ts";
import { deletePage } from "../trash/deleting.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import type { PageSearch } from "../search.ts";
import { useSettings } from "../settings/settings-query.ts";
import { printItems } from "../print/print-store.ts";
import { copyLinkItem } from "../shell/copy-link.ts";
import { elsewhereItems } from "../shell/open-in-window.ts";
import { pageLink } from "../shell/links.ts";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { useWideScreen } from "../shell/use-wide-screen.ts";
import { useFocusBack } from "../use-focus-back.ts";
import { useStartWorkspace } from "../workspaces/start-from-page.tsx";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { copyMarkdownItem } from "./copy-page.ts";
import { duplicateHere } from "./copies.ts";
import { closeHistory, openHistory } from "./history-place.ts";
import { askWhereTo } from "./move-page-store.ts";
import { askRepeat } from "../repeats/repeat-store.ts";
import { outlineItem, useOutline } from "./outline.ts";
import { setLocked, setWide } from "./page-changes.ts";
import { newPage, usePages } from "./pages-query.ts";
import { StylePanel } from "./style-panel.tsx";
import { saveAsTemplate } from "./template-changes.ts";
import { useEveryRowItem } from "./templates.tsx";
import { Covered } from "./with-side.tsx";
import { WordCount } from "./word-count.tsx";

/** The Workspace a Page is in, if that is closed: it takes no more Pages. */
export function useClosedWorkspaceOf(page: Page) {
  const workspace = useQuery(workspacesQuery).data?.find(({ id }) => id === page.workspaceId);
  return workspace && workspaceStateFacts[workspace.state].ended ? workspace : undefined;
}

export function PageMenu({
  page,
  historyShows = false,
  coversEnd,
  isBeside = false,
  code,
}: {
  page: Page;
  historyShows?: boolean;
  /** Something floats over the Page's right part, where the outline would be. */
  coversEnd: boolean;
  /** It is a row beside its list, which has no top bar of its own. */
  isBeside?: boolean;
  /** Of a Custom block: whether its code shows in place of what it draws. */
  code?: { shows: boolean; show: (shows: boolean) => void } | undefined;
}) {
  // Then there are no words in sight to find.
  const covered = useContext(Covered);
  const find = useFindItem({ beside: isBeside });
  const outline = useOutline(page.id);
  const router = useRouter();
  const keybindings = useSettings()?.keybindings;
  const closed = useClosedWorkspaceOf(page) !== undefined;
  const start = useStartWorkspace(page);
  const every = useEveryRowItem(page);
  const isRow = databaseOf(usePages() ?? [], page) !== undefined;
  const isPhone = !useWideScreen();
  const button = useFocusBack<HTMLButtonElement>(historyShows);
  /** What "Style" stands at, while it is open. */
  const [styling, setStyling] = useState<HTMLElement | null>(null);
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            ref={button}
            variant="ghost"
            size="icon-sm"
            aria-label={t("shell.moreFor", { title: pageTitle(page) })}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <TreeDropdownItems
          foot={!covered && !page.database && !page.block && <WordCount pageId={page.id} />}
          // Whoever does something with a new Page wants it, also without a word in it.
          onRun={() => staysNow(page.id)}
          items={[
            ...(covered ? [] : [find]),
            ...((isPhone || coversEnd) && !covered && outline ? [outlineItem(outline)] : []),
            ...((isPhone || isBeside) && !covered && start ? [start] : []),
            // What is inside a Database are its rows, which its own New makes.
            ...(page.database
              ? []
              : [
                  {
                    label: t("pages.menu.newInside"),
                    run: () => void newPage(router, insideOf(page)),
                    withheld: closed ? t("pages.menu.workspaceClosed") : null,
                  },
                ]),
            {
              label: t("shell.moveTo"),
              run: () => askWhereTo(page.id),
              keys: shortcutLabel("page.move", keybindings),
            },
            {
              label: t("shell.duplicate"),
              run: () => void duplicateHere(router, page),
              withheld: closed ? t("pages.menu.workspaceClosed") : null,
            },
            ...(isTemplate(page)
              ? every
              : [
                  {
                    label: t("pages.menu.saveAsTemplate"),
                    run: () => void saveAsTemplate(router, page),
                  },
                  ...(isRow && !closed
                    ? [{ label: t("pages.menu.repeat"), run: () => askRepeat(page.id) }]
                    : []),
                ]),
            ...elsewhereItems(router, pageLink(page)),
            copyLinkItem(router, pageLink(page)),
            copyMarkdownItem(router.options.context.queryClient, page),
            ...(code
              ? [
                  {
                    label: t("blocks.showCode"),
                    picked: code.shows,
                    run: () => code.show(!code.shows),
                  },
                ]
              : []),
            ...(covered
              ? []
              : [
                  {
                    label: t("pages.look.name"),
                    run: () => setStyling(button.current),
                    withheld: page.locked ? t("pages.lock.isLocked") : null,
                  },
                ]),
            // A phone shows every Page in all its width, and a card is as wide as it is dragged.
            ...(isPhone || isBeside
              ? []
              : [
                  {
                    label: t("pages.menu.fullWidth"),
                    picked: page.wide,
                    run: () => void setWide(router.options.context.queryClient, page, !page.wide),
                  },
                ]),
            // What a Database is lies in its rows and its Views, which a lock has no say over.
            ...(page.database
              ? []
              : [
                  {
                    label: t(page.locked ? "pages.lock.unlock" : "pages.lock.lock"),
                    run: () =>
                      void setLocked(router.options.context.queryClient, page, !page.locked),
                  },
                ]),
            {
              label: historyShows ? t("shell.history.close") : t("shell.history.name"),
              run: () => (historyShows ? closeHistory : openHistory)(router, page),
            },
            ...(page.database
              ? [
                  importItem(page, {
                    view: () => {
                      const { view }: PageSearch = router.state.location.search;
                      return view;
                    },
                    withheld: closed ? t("pages.menu.workspaceClosed") : null,
                  }),
                ]
              : []),
            exportItem({ kind: "page", id: page.id }),
            // What covers it isn't the Page.
            ...(covered ? [] : printItems(page, shortcutLabel("page.print", keybindings))),
            {
              label: t("shell.delete"),
              run: () => void deletePage(router.options.context.queryClient, page),
              separated: true,
            },
          ]}
        />
      </DropdownMenu>
      <StylePanel
        open={styling !== null}
        anchor={styling}
        page={page}
        onClose={() => setStyling(null)}
      />
    </>
  );
}
