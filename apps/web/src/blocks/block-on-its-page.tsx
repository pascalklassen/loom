// A Custom block on the Page that holds it. One that draws a View shows there what it draws of
// that, so that it can be looked at while its code changes.

import { pageTitle, rowsIn, type Day, type Page, type View } from "@loom/contract";
import { colourIn, conditionsOf, rowsOf } from "@loom/databases";
import { t } from "@loom/language";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { useMemo, type ComponentProps } from "react";
import { useDatabase, useToday, type OpenDatabase } from "../databases/database-query.ts";
import { usePages } from "../pages/pages-query.ts";
import { pageLink } from "../shell/links.ts";
import { drawsViewsQuery } from "./block-query.ts";
import { CustomBlock } from "./custom-block.tsx";
import { useBlockRows } from "./use-block-rows.ts";

type Shown = Pick<ComponentProps<typeof CustomBlock>, "code" | "title" | "showCode">;

export function BlockOnItsPage({
  page,
  code,
  showCode,
}: { page: Page } & Pick<Shown, "code" | "showCode">) {
  const { data: views } = useQuery(drawsViewsQuery(page.id));
  const [first] = views ?? [];
  const shown = { code, showCode, title: pageTitle(page) };
  if (!first) return <CustomBlock {...shown} hasRows={views === undefined} />;
  return <WithItsView {...shown} {...first} />;
}

function WithItsView({
  databaseId,
  viewId,
  ...shown
}: Shown & { databaseId: string; viewId: string }) {
  const database = useDatabase(databaseId);
  const today = useToday();
  const of = usePages()?.find(({ id }) => id === databaseId);
  const view = database?.setup.views.find(({ id }) => id === viewId);
  if (!database || !today || !of || !view) return <CustomBlock {...shown} hasRows />;
  return <DrawingRows {...shown} {...{ of, database, view, today }} />;
}

function DrawingRows({
  of,
  database: { setup, valuesOf, waits },
  view,
  today,
  ...shown
}: Shown & { of: Page; database: OpenDatabase; view: View; today: Day }) {
  const router = useRouter();
  const pages = usePages();
  const unsure = conditionsOf(setup, view).some(({ property }) => waits(property));
  const rows = useMemo(() => {
    const sorts = view.sorts.filter(({ property }) => !waits(property));
    return rowsOf(rowsIn(pages ?? [], of), { setup, view: { ...view, sorts }, valuesOf, today });
  }, [pages, of, setup, view, valuesOf, waits, today]);
  const colourOf = useMemo(() => {
    const colourWith = colourIn({ setup, view, waits, today });
    return (rowId: string) => colourWith(valuesOf(rowId));
  }, [setup, view, waits, today, valuesOf]);
  const given = useBlockRows({ setup, valuesOf, rows, colourOf, unsure, today });
  return (
    <div className="flex flex-col gap-3">
      <p className="text-row text-muted-foreground">
        <Link
          {...pageLink(of)}
          search={{ view: view.id }}
          className="inline-flex items-center rounded-sm text-link underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11"
        >
          {t("blocks.rowsOf", { view: view.name, database: pageTitle(of) })}
        </Link>
      </p>
      <CustomBlock
        {...shown}
        hasRows
        rows={given}
        openRow={(id) => void router.navigate(pageLink({ id }))}
      />
    </div>
  );
}
