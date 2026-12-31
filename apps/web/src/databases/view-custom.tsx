// A View that a Custom block draws: its rows go into the block's frame, and what the block
// makes of them stands in the place of a layout of Loom's own.

import { pageTitle, type Page, type View } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { use } from "react";
import { blockCodeQuery } from "../blocks/block-query.ts";
import { AskButton, CustomBlock, Failed, Starting } from "../blocks/custom-block.tsx";
import { useBlockChanges, type AddRow } from "../blocks/use-block-changes.ts";
import { useBlockRows } from "../blocks/use-block-rows.ts";
import { withReason } from "../failure.ts";
import { AskClaude } from "../pages/page-chat.ts";
import { pageLink } from "../shell/links.ts";
import { restore, useRestoring } from "../trash/deleting.ts";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import type { OpenDatabase } from "./database-query.ts";
import { NewRowTitle } from "./new-row.tsx";
import { OnlyToRead } from "./only-to-read.ts";
import type { ViewHandle } from "./view-changes.ts";
import type { ShownRows } from "./view-frame.tsx";

type Shown = ShownRows &
  ViewHandle & {
    /** The Database's Page. */
    page: Page;
    database: OpenDatabase;
    /** Adds a row that fits the View; null where it takes none. */
    addRow: AddRow | null;
  };

/** The Custom block that draws a View, while it is there. */
export const blockOf = (
  { layout, block }: Pick<View, "layout" | "block">,
  pages: readonly Page[],
): Page | undefined =>
  layout === "custom" ? pages.find((page) => page.block && page.id === block) : undefined;

/** The Custom blocks that a View of this Database can have: those of its Project. */
export const blocksFor = (pages: readonly Page[], { projectId }: Page): Page[] =>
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
  const { view, change, naming } = shown;
  return (
    <div className="flex flex-col gap-3">
      {naming && (
        <div className="flex min-h-11 items-center rounded-xl bg-popover px-1 shadow-card">
          <NewRowTitle naming={naming} />
        </div>
      )}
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
}: Shown & { block: Page }) {
  const router = useRouter();
  const ask = use(AskClaude);
  const { data: code, error, refetch } = useQuery(blockCodeQuery(block));
  const { mayChange, mayAdd, changeWith } = useBlockChanges({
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
  if (code === undefined) {
    if (!error) return <Starting waits />;
    return (
      <Failed
        act={
          <Button variant="outline" onClick={() => void refetch()}>
            {t("common.tryAgain")}
          </Button>
        }
      >
        {withReason(t("blocks.notLoaded", { block: pageTitle(block) }), error)}
      </Failed>
    );
  }
  return (
    // What is asked about is the block, not only the Database around it.
    <AskClaude value={ask && ((words) => ask(words, block))}>
      <CustomBlock
        code={code}
        title={label}
        showCode={() => void router.navigate(pageLink(block))}
        rows={given}
        hasRows
        openRow={(id) => void router.navigate(pageLink({ id }))}
        change={given && changeWith?.(given)}
      />
    </AskClaude>
  );
}

/** It has no block yet, or the one it had was deleted. */
function NothingDraws({ view, change, blocks }: ViewHandle & { blocks: readonly Page[] }) {
  const queryClient = useQueryClient();
  const ask = use(AskClaude);
  const onlyToRead = use(OnlyToRead);
  const lost = entryOfPage(useTrash(), view.block ?? "")?.pages.find(({ id }) => id === view.block);
  const restoring = useRestoring(view.block ?? "");
  return (
    <div className="flex flex-col items-start gap-3 py-4 text-row">
      <p className="text-muted-foreground">
        {lost ? t("blocks.deleted", { block: pageTitle(lost) }) : t("blocks.needed")}
      </p>
      {!onlyToRead && (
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
