// "Move to…": every place a Page can go, with a search. It goes on top of what is
// there, with everything in it. What dragging it onto a row does.

import {
  directlyIn,
  fold,
  holdsEvery,
  insideOf,
  isTemplate,
  movePage,
  pageHolder,
  pagesByHolder,
  pagesInReachOf,
  pagesUnder,
  pageTitle,
  searchWords,
  type Page,
  type PagePlace,
} from "@loom/contract";
import { t } from "@loom/language";
import { CommandDialog } from "@loom/ui/components/command";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { useSidebar } from "../shell/sidebar-store.ts";
import { thingOf } from "../shell/things.tsx";
import { step, useKnown, type Known } from "../shell/trail.ts";
import { orderWorkspaces } from "../workspaces/workspace-order.ts";
import { useMovePage } from "./move-page-store.ts";
import { movePageTo } from "./pages-query.ts";
import { PlaceList } from "./place-list.tsx";

const close = () => useMovePage.setState({ open: false });

export function MovePageDialog() {
  const { open, pageId } = useMovePage();
  const known: Known = { ...useKnown(), projects: useProjects() ?? [] };
  const page = known.pages.find(({ id }) => id === pageId);
  return (
    <CommandDialog
      open={open && page !== undefined}
      onOpenChange={close}
      title={page ? t("pages.move.to", { title: pageTitle(page) }) : t("shell.moveTo")}
      description={t("pages.move.help")}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        returnFocus();
      }}
    >
      {page && <Places page={page} known={known} />}
    </CommandDialog>
  );
}

/** To what asked, or to the Page's row: one that moved is a new row in its new place. */
function returnFocus(): void {
  const { opener, pageId } = useMovePage.getState();
  const row = () =>
    document.querySelector<HTMLElement>(
      `[data-tree="projects"] [data-tree-item="${CSS.escape(step.page(pageId ?? ""))}"]`,
    );
  (opener?.isConnected ? opener : row())?.focus();
}

function Places({ page, known }: { page: Page; known: Known }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const workspaceOrder = useSettings()?.workspaceOrder;
  const places = placesFor(page, known, workspaceOrder)
    .filter((place) => fit(place, search) > 0)
    .toSorted((a, b) => fit(b, search) - fit(a, search));
  return (
    <PlaceList
      prompt={t("pages.move.to", { title: pageTitle(page) })}
      label={t("pages.move.search")}
      nothing={t("pages.move.none")}
      places={places.map((to) => {
        const isHere = pageHolder(to.place) === pageHolder(page);
        const aside = isHere ? t("pages.move.here") : to.within.join(" › ");
        return { ...to, aside, disabled: isHere };
      })}
      search={search}
      onSearch={setSearch}
      onPick={({ key, way, place }) => {
        close();
        void movePageTo(queryClient, page.id, { in: place });
        // So that its row shows where it went.
        useSidebar.getState().setUnfolded([...way, key], true);
      }}
    />
  );
}

/**
 * How well a place fits what is typed: 0 when a word of it is in no name, that of
 * the place or of what it is in; its own name counts most.
 */
function fit({ title, within }: PlaceToGo, search: string): number {
  if (!holdsEvery([title, ...within].join("\n"), searchWords(search))) return 0;
  const [typed, own] = [fold(search).trim(), fold(title)];
  return own.startsWith(typed) ? 3 : own.includes(typed) ? 2 : 1;
}

interface PlaceToGo {
  /** Its step in the trail, and those above it. */
  key: string;
  way: string[];
  title: string;
  /** The names of what it is in. */
  within: string[];
  icon: ReactNode;
  place: PagePlace;
}

/**
 * Every Project, open Workspace and Page, as the tree has them, the Page's own
 * Project first. Not the Page itself, nor what is in it, nor what is in a Template it
 * isn't in.
 */
function placesFor(
  page: Page,
  known: Known,
  workspaceOrder: Record<string, string[]> | undefined,
): PlaceToGo[] {
  const { pages, workspaces, projects } = known;
  const moving = new Set([page.id, ...pagesUnder(pages, page.id).map(({ id }) => id)]);
  const held = pagesByHolder(pagesInReachOf(page, pages).filter(({ id }) => !moving.has(id)));
  const placeAt = (key: string, way: string[], place: PagePlace): PlaceToGo[] => {
    const thing = thingOf(key, known);
    return thing ? [{ ...thing, key, way, place }] : [];
  };
  const pagesAt = (place: PagePlace, way: string[]): PlaceToGo[] =>
    (held.get(pageHolder(place)) ?? []).flatMap((each) => {
      const key = step.page(each.id);
      const inside = insideOf(each);
      // A Database takes a Page as a row; into its rows one goes from their own pages.
      return [
        ...placeAt(key, way, inside),
        ...(each.database ? [] : pagesAt(inside, [...way, key])),
      ];
    });
  const all = projects
    .toSorted((a, b) => Number(b.id === page.projectId) - Number(a.id === page.projectId))
    .flatMap(({ id: projectId }) => {
      const key = step.project(projectId);
      const directly = directlyIn(projectId);
      const { live } = orderWorkspaces(
        workspaces.filter((workspace) => workspace.projectId === projectId),
        workspaceOrder?.[projectId],
      );
      return [
        ...placeAt(key, [], directly),
        ...live.flatMap(({ id }) => {
          const place = { ...directly, workspaceId: id };
          const own = step.workspace(id);
          return [...placeAt(own, [key], place), ...pagesAt(place, [key, own])];
        }),
        ...pagesAt(directly, [key]),
      ];
    });
  // Not every place takes one.
  if (!isTemplate(page)) return all;
  return all.filter(({ place }) => typeof movePage(pages, page.id, { in: place }) !== "string");
}
