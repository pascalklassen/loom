// What a Pages Property may link to, in its panel: any Page, or the rows of one
// Database, and one of them or several. A limit is taken once every link fits.

import { pagesInReachOf, pageTitle, rowsIn, type Page, type Property } from "@loom/contract";
import { limitTrouble, listIn } from "@loom/databases";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { usePageNames } from "../pages/linked.ts";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import type { OpenDatabase } from "./database-query.ts";
import { Picker } from "./picker.tsx";
import { changeProperty } from "./property-changes.ts";

export function PagesSetup({
  databaseId,
  database,
  property,
}: {
  databaseId: string;
  database: OpenDatabase;
  property: Property;
}) {
  const queryClient = useQueryClient();
  const nameOf = usePageNames();
  const pages = usePages() ?? [];
  const projects = useProjects() ?? [];
  /** Why a limit wasn't set, and which. */
  const [trouble, setTrouble] = useState<{ of: "linksTo" | "single"; why: string } | null>(null);
  const { linksTo, single = false } = property;
  const projectName = ({ projectId }: Page) => projects.find(({ id }) => id === projectId)?.name;
  const here = pages.find(({ id }) => id === databaseId);
  const databases = pagesInReachOf({ template: here?.template }, pages)
    .filter((page) => page.database)
    .map((page) => ({ page, project: projectName(page) ?? "" }))
    .toSorted(
      (a, b) =>
        a.project.localeCompare(b.project) || pageTitle(a.page).localeCompare(pageTitle(b.page)),
    );
  const limit = (to: { linksTo?: string | null; single?: boolean }) => {
    const next = { linksTo, single, ...to };
    const held = rowsIn(pages, { id: databaseId }).map(({ id }) =>
      listIn(database.valuesOf(id)[property.id]),
    );
    const why = limitTrouble({ linksTo: next.linksTo ?? undefined, single: next.single }, held, {
      title: next.linksTo ? nameOf(next.linksTo) : "",
      homeOf: (id) => pages.find((page) => page.id === id)?.parentId,
    });
    setTrouble(why === null ? null : { of: to.single === undefined ? "linksTo" : "single", why });
    if (why === null) void changeProperty(queryClient, databaseId, property, to);
  };
  const troubleOf = (of: "linksTo" | "single") =>
    trouble?.of === of && (
      <p role="alert" className="px-1 text-xs text-destructive">
        {trouble.why}
      </p>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-row items-center gap-2 px-1">
        <span className="w-18 shrink-0 text-muted-foreground">{t("databases.setup.linksTo")}</span>
        <Picker
          label={t("databases.setup.linksTo")}
          now={linksTo ?? null}
          words={linksTo && nameOf(linksTo)}
          size="default"
          choices={[
            { id: null, name: t("databases.setup.anyPage") },
            ...databases.map(({ page, project }) => ({
              id: page.id,
              name: `${project && `${project} / `}${pageTitle(page)}`,
              sign: <PageIcon {...page} />,
            })),
          ]}
          onPick={(id) => limit({ linksTo: id })}
        />
      </div>
      {troubleOf("linksTo")}
      <Checkbox className="mx-1" checked={single} onCheckedChange={(on) => limit({ single: on })}>
        {t("databases.setup.onePage")}
      </Checkbox>
      {troubleOf("single")}
    </div>
  );
}
