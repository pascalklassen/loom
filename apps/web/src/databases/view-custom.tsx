// A View that a Custom block draws: its rows go into the block's frame, and what the block
// makes of them stands in the place of a layout of Loom's own.

import { pageTitle, type Page, type View } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { use } from "react";
import { AskButton, CustomBlock } from "../blocks/custom-block.tsx";
import { useBlockChanges, type AddRow } from "../blocks/use-block-changes.ts";
import { useBlockRows } from "../blocks/use-block-rows.ts";
import { WithCode } from "../blocks/with-code.tsx";
import { AskClaude } from "../pages/page-chat.ts";
import { pageLink } from "../shell/links.ts";
import { restore, useRestoring } from "../trash/deleting.ts";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import type { OpenDatabase } from "./database-query.ts";
import { standsByNothing, type Layout, type ShownRows, type ToDraw } from "./layout.ts";
import { NoRows } from "./no-rows.tsx";
import { useSetupStays } from "./only-to-read.ts";
import { useOpenRow } from "./row-link.tsx";
import { RowsOpen } from "./rows-beside.ts";
import { inARow } from "./rows-in-order.ts";
import type { ViewHandle } from "./view-changes.ts";

type Shown = ShownRows &
  ViewHandle & {
    /** The Database's Page. */
    page: Page;
    database: OpenDatabase;
    /** Adds a row that fits the View; null where it takes none. */
    addRow: AddRow | null;
  };

/** The Custom block that draws a View, while it is there. */
const blockOf = (
  { layout, block }: Pick<View, "layout" | "block">,
  pages: readonly Page[],
): Page | undefined =>
  layout === "custom" ? pages.find((page) => page.block && page.id === block) : undefined;

/** The Custom blocks that a View of this Database can have: those of its Project. */
const blocksFor = (pages: readonly Page[], { projectId }: Page): Page[] =>
  pages.filter((page) => page.block && page.projectId === projectId);

export function ViewCustom({
  blocks,
  block,
  ...shown
}: Shown & {
  /** The one that draws it; undefined while it has none. */
  block: Page | undefined;
  /** Those it could have. */
  blocks: readonly Page[];
}) {
  const { view, change } = shown;
  return (
    <div className="flex flex-col gap-3">
      {block ? (
        <DrawnBy key={block.id} block={block} {...shown} />
      ) : (
        <NothingDraws view={view} change={change} blocks={blocks} />
      )}
    </div>
  );
}

function DrawnBy({
  block,
  label,
  page,
  database,
  addRow,
  valuesOf,
  rows,
  colourOf,
  unsure,
  today,
  view,
}: Shown & { block: Page }) {
  const router = useRouter();
  const openRow = useOpenRow(view.id, use(RowsOpen));
  const { mayChange, mayAdd, whyNot, changeWith } = useBlockChanges({
    page,
    database,
    block,
    addRow,
    today,
  });
  const given = useBlockRows({
    setup: database.setup,
    valuesOf,
    rows,
    colourOf,
    unsure,
    today,
    mayChange,
    mayAdd,
  });
  return (
    <WithCode block={block}>
      {(code) => (
        <CustomBlock
          code={code}
          title={label}
          showCode={() => void router.navigate(pageLink(block))}
          rows={given}
          hasRows
          openRow={(id) => {
            const row = rows.find((each) => each.id === id);
            if (row) openRow(row);
          }}
          whyNot={whyNot}
          change={given && changeWith?.(given)}
        />
      )}
    </WithCode>
  );
}

/** It has no block yet, or the one it had was deleted. */
function NothingDraws({ view, change, blocks }: ViewHandle & { blocks: readonly Page[] }) {
  const queryClient = useQueryClient();
  const ask = use(AskClaude);
  const stays = useSetupStays();
  const lost = entryOfPage(useTrash(), view.block ?? "")?.pages.find(({ id }) => id === view.block);
  const restoring = useRestoring(view.block ?? "");
  return (
    <div className="flex flex-col items-start gap-3 py-4 text-row">
      <p className="text-muted-foreground">
        {lost ? t("blocks.deleted", { block: pageTitle(lost) }) : t("blocks.needed")}
      </p>
      {!stays && (
        <div className="flex flex-wrap gap-2">
          {lost && (
            <Button
              variant="outline"
              disabled={restoring}
              onClick={() => void restore(queryClient, lost.id)}
            >
              {t("databases.setup.restore", { name: pageTitle(lost) })}
            </Button>
          )}
          {ask && <AskButton ask={() => ask()} />}
          {blocks.map((block) => (
            <Button key={block.id} variant="outline" onClick={() => change({ block: block.id })}>
              {t("blocks.use", { block: pageTitle(block) })}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function DrawCustom(of: ToDraw) {
  const { page, pages, database, view, change, rows, shown, adding, broken, none } = of;
  const block = blockOf(view, pages);
  return (
    <>
      {block && broken}
      <ViewCustom
        {...shown}
        view={view}
        change={change}
        page={page}
        database={database}
        addRow={adding.add}
        block={block}
        blocks={blocksFor(pages, page)}
        // All of them: what a block leaves out is its own to say.
        rows={rows.fitting}
      />
      {block && <NoRows why={none} />}
    </>
  );
}

export const customLayout: Layout = {
  stands: ({ view, pages }) => ({
    ...standsByNothing,
    isLaidOut: blockOf(view, pages) !== undefined,
  }),
  through: inARow,
  settings: ({ page, pages, view, change, router }) => {
    const blocks = blocksFor(pages, page);
    const drawing = blockOf(view, pages);
    return [
      ...(blocks.length > 0
        ? [
            {
              label: t("blocks.drawnBy"),
              choices: blocks.map((block) => ({
                label: pageTitle(block),
                picked: block.id === view.block,
                run: () => block.id !== view.block && change({ block: block.id }),
              })),
            },
          ]
        : []),
      ...(drawing
        ? [
            {
              label: t("pages.openNamed", { title: pageTitle(drawing) }),
              run: () => void router.navigate(pageLink(drawing)),
            },
          ]
        : []),
    ];
  },
  Draw: DrawCustom,
};
