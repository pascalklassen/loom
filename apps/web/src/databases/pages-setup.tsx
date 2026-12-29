// What a Pages Property may link to, in its panel: any Page, or the rows of one
// Database, and one of them or several. A limit is taken once every link fits.

import { pageTitle, rowsIn, type Page, type Property } from "@loom/contract";
import { limitTrouble, listIn } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { Checkbox } from "@loom/ui/components/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { useLinkNames } from "../pages/linked-pages.ts";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import type { OpenDatabase } from "./database-query.ts";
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
  const nameOf = useLinkNames();
  const pages = usePages() ?? [];
  const projects = useProjects() ?? [];
  /** Why a limit wasn't set, and which. */
  const [trouble, setTrouble] = useState<{ of: "linksTo" | "single"; why: string } | null>(null);
  const { linksTo, single = false } = property;
  const projectName = ({ projectId }: Page) => projects.find(({ id }) => id === projectId)?.name;
  const databases = pages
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
  const now = linksTo === undefined ? "Any Page" : nameOf(linksTo);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-row items-center gap-2 px-1">
        <span className="w-14 shrink-0 text-muted-foreground">Links to</span>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" aria-label={`Links to: ${now}`} className="min-w-0 shrink">
              <span className="truncate">{now}</span>
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-w-72">
            <DropdownMenuItem onSelect={() => linksTo !== undefined && limit({ linksTo: null })}>
              Any Page
              {linksTo === undefined && <Check aria-hidden className="ml-auto" />}
            </DropdownMenuItem>
            {databases.map(({ page, project }) => (
              <DropdownMenuItem
                key={page.id}
                onSelect={() => page.id !== linksTo && limit({ linksTo: page.id })}
              >
                <PageIcon {...page} />
                <span className="truncate">
                  {project && `${project} / `}
                  {pageTitle(page)}
                </span>
                {page.id === linksTo && <Check aria-hidden className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {troubleOf("linksTo")}
      <Checkbox className="mx-1" checked={single} onCheckedChange={(on) => limit({ single: on })}>
        Only one Page
      </Checkbox>
      {troubleOf("single")}
    </div>
  );
}
