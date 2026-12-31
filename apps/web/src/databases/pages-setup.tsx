// What a Pages Property may link to, in its panel: any Page, or the rows of one
// Database, and one of them or several. A limit is taken once every link fits. That one
// Database can show the other side of it, which rows link to its own, in a Property there.

import { pagesInReachOf, pageTitle, rowsIn, type Page, type Property } from "@loom/contract";
import { limitTrouble, listIn, otherSidesOf, propertiesOf } from "@loom/databases";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import { Switch } from "@loom/ui/components/switch";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { usePageNames } from "../pages/linked.ts";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { databasesQuery, did, type OpenDatabase } from "./database-query.ts";
import { Picker } from "./picker.tsx";
import { addProperty, changeProperty, removeProperty } from "./property-changes.ts";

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
  const other = useOtherSide(property);
  const limit = (to: { linksTo?: string | null; single?: boolean }) => {
    const next = { linksTo, single, ...to };
    if (next.linksTo !== linksTo && other) {
      const why = t("refused.databases.hasOtherSide", { property: other.property.name });
      setTrouble({ of: "linksTo", why });
      return;
    }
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
      {linksTo !== undefined && (
        <>
          <ShowThere key={linksTo} databaseId={databaseId} property={property} home={linksTo} />
          {linksTo !== databaseId && (
            <AreSprints databaseId={databaseId} property={property} home={linksTo} />
          )}
        </>
      )}
    </div>
  );
}

/** Whether the Database that the links lead to shows the other side of them, in a Property of its own. */
function ShowThere({
  databaseId,
  property,
  home,
}: {
  databaseId: string;
  property: Property;
  home: string;
}) {
  const queryClient = useQueryClient();
  const nameOf = usePageNames();
  const other = useOtherSide(property);
  const isThere = other !== undefined;
  /** What was asked for, until the Databases say it is so. */
  const [asked, setAsked] = useState<boolean | null>(null);
  if (asked === isThere) setAsked(null);
  const turn = async (on: boolean) => {
    setAsked(on);
    if (!on) {
      if (other) await removeProperty(queryClient, home, other.property, databaseId);
      setAsked(null);
      return;
    }
    const made = await addProperty(queryClient, home, {
      name: "",
      type: "pages",
      mirrors: property.id,
      at: databaseId,
      view: undefined,
    });
    if (!made) {
      setAsked(null);
      return;
    }
    const words = { database: nameOf(home), property: made.property.name };
    did(queryClient, t("databases.done.otherSide", words), made.changes);
  };
  return (
    <Switch className="mx-1" checked={asked ?? isThere} onCheckedChange={(on) => void turn(on)}>
      {home === databaseId
        ? t("databases.setup.showOtherWay")
        : t("databases.setup.showThere", { database: nameOf(home) })}
    </Switch>
  );
}

/** Whether the rows that it links to are sprints, and by which of their Dates (docs/adr/0025). */
function AreSprints({
  databaseId,
  property,
  home,
}: {
  databaseId: string;
  property: Property;
  home: string;
}) {
  const queryClient = useQueryClient();
  const { data: databases = [] } = useQuery(databasesQuery);
  const there = databases.find(({ id }) => id === home);
  const dates = there ? propertiesOf(there).filter(({ type }) => type === "date") : [];
  const by = dates.find(({ id }) => id === property.sprints);
  if (dates.length === 0) return null;
  const set = (sprints: string | null) =>
    void changeProperty(queryClient, databaseId, property, { sprints });
  return (
    <>
      <Switch
        className="mx-1"
        checked={by !== undefined}
        onCheckedChange={(on) => set(on ? dates[0]!.id : null)}
      >
        {t("databases.sprints.isSprints")}
      </Switch>
      {by && dates.length > 1 && (
        <div className="flex min-h-row items-center gap-2 px-1">
          <span className="shrink-0 text-muted-foreground">
            {t("databases.sprints.isSprintsBy")}
          </span>
          <Picker
            label={t("databases.sprints.isSprintsBy")}
            size="default"
            now={by.id}
            choices={dates.map(({ id, name }) => ({ id, name }))}
            onPick={set}
          />
        </div>
      )}
    </>
  );
}

/** The Property that shows the other side of a link, and its Database. */
function useOtherSide({ id, linksTo }: Property) {
  const { data: databases = [] } = useQuery(databasesQuery);
  const there = databases.filter((each) => each.id === linksTo);
  return otherSidesOf(there, id)[0];
}

/** The same panel for the other side: it is set up where the link is. */
export function OtherSideSetup({ property: { linksTo, mirrors } }: { property: Property }) {
  const nameOf = usePageNames();
  const { data: databases = [] } = useQuery(databasesQuery);
  const link = databases
    .find(({ id }) => id === linksTo)
    ?.properties.find(({ id }) => id === mirrors);
  return (
    link && (
      <p className="px-1 text-xs text-muted-foreground">
        {t("databases.setup.otherSide", { database: nameOf(linksTo!), property: link.name })}
      </p>
    )
  );
}
