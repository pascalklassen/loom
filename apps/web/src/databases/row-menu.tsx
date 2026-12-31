// A row's "…" in a View: what there is to do with its Page, and its place among the
// others where that is given by hand.

import { pageTitle, type Page } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { use } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { duplicatePage, whyNoDuplicate } from "../pages/copies.ts";
import { askWhereTo } from "../pages/move-page-store.ts";
import { pageLink } from "../shell/links.ts";
import { elsewhereItems } from "../shell/open-in-window.ts";
import { askRepeat } from "../repeats/repeat-store.ts";
import { TreeDropdownItems, type MenuOfChoices, type TreeMenuItem } from "../shell/tree-menu.tsx";
import { deletePage } from "../trash/deleting.ts";
import { OnlyToRead } from "./only-to-read.ts";
import { RowRenames } from "./rename-row.tsx";
import { RowsBeside } from "./rows-beside.ts";
import { RowsPicked } from "./selected-rows.tsx";
import type { RowOrder } from "./use-row-order.ts";

const platform = detectPlatform();

export function RowMenu({
  row,
  order,
  into,
  days = [],
  sub = [],
  size = "icon-sm",
}: {
  row: Page;
  /** Where the rows stand in one order: its place there. */
  order?: Pick<RowOrder, "withheld" | "step">;
  /** Of a card, or a row in a group: the columns or groups it can go to. */
  into?: MenuOfChoices | undefined;
  /** On a calendar: the ways to another day. */
  days?: readonly TreeMenuItem[];
  /** Where the View shows sub-items: a new one, and the ways under another row and out again. */
  sub?: readonly TreeMenuItem[];
  /** Smaller where the row itself is small: on a day of a month. */
  size?: "icon-sm" | "icon-xs";
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const beside = use(RowsBeside);
  const renames = use(RowRenames);
  const picked = use(RowsPicked);
  if (use(OnlyToRead)) return null;
  return (
    <DropdownMenu modal={false}>
      <span className="flex justify-end opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 has-data-[state=open]:opacity-100 touch:opacity-100">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size={size}
            data-row-more=""
            aria-label={t("shell.moreFor", { title: pageTitle(row) })}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
      </span>
      <TreeDropdownItems
        items={[
          {
            label: beside ? t("databases.beside.open") : t("common.open"),
            run: () => void router.navigate(pageLink(row)),
          },
          ...elsewhereItems(router, pageLink(row)),
          ...(renames
            ? [
                {
                  label: t("databases.view.rename"),
                  keys: "F2",
                  withheld: row.locked ? t("pages.lock.isLocked") : null,
                  run: () => renames.start(row.id),
                },
              ]
            : []),
          ...(picked && !picked.has(row.id)
            ? [
                {
                  label: t("databases.selected.select"),
                  keys: t("databases.selected.key"),
                  run: () => picked.toggle(row.id),
                },
              ]
            : []),
          ...(into ? [into] : []),
          ...days,
          ...(order
            ? [
                {
                  label: t("shell.moveUp"),
                  separated: true,
                  keys: formatChord("Alt+ArrowUp", platform),
                  withheld: order.withheld(row.id, -1),
                  run: () => order.step(row.id, -1),
                },
                {
                  label: t("shell.moveDown"),
                  keys: formatChord("Alt+ArrowDown", platform),
                  withheld: order.withheld(row.id, 1),
                  run: () => order.step(row.id, 1),
                },
              ]
            : []),
          ...sub,
          {
            label: t("shell.moveTo"),
            separated: sub.length > 0,
            run: () => askWhereTo(row.id),
          },
          {
            label: t("shell.duplicate"),
            withheld: whyNoDuplicate(queryClient, row),
            run: () => void duplicatePage(queryClient, row),
          },
          { label: t("databases.view.repeat"), run: () => askRepeat(row.id) },
          {
            label: t("shell.delete"),
            run: () => void deletePage(queryClient, row),
            separated: true,
          },
        ]}
      />
    </DropdownMenu>
  );
}
