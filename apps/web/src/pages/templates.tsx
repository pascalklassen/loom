// Templates where one is picked: the list of a Database's or a Project's, what an empty
// Page can start from, and the line over one that is open.

import {
  databaseOf,
  directlyIn,
  everyTemplateOf,
  isTemplate,
  pageTitle,
  templatesOf,
  type Page,
} from "@loom/contract";
import { repeatOf } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ChevronDown, Ellipsis, LoaderCircle, Plus } from "lucide-react";
import { useState, type ReactNode, type RefObject } from "react";
import { databaseQuery } from "../databases/database-query.ts";
import { TemplateRepeat } from "../repeats/repeat-lines.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { pageLink } from "../shell/links.ts";
import { PageSection } from "../shell/page.tsx";
import { TreeDropdownItems, type TreeMenuItem } from "../shell/tree-menu.tsx";
import { deletePage } from "../trash/deleting.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { PageIcon } from "./page-icon.tsx";
import { newPage, usePages } from "./pages-query.ts";
import { TemplateTitle } from "./template-title.tsx";
import { newTemplate, setEveryTemplate, startFrom } from "./template-changes.ts";

/** The Database a Template is of, and whether every new row there starts from it. */
function useHomeOf(template: Page): {
  database: Page | undefined;
  every: boolean;
  /** Whether it makes rows by itself. */
  repeats: boolean;
} {
  const pages = usePages() ?? [];
  const database = isTemplate(template) ? databaseOf(pages, template) : undefined;
  const { data } = useQuery({
    ...databaseQuery(database?.id ?? ""),
    enabled: database !== undefined,
  });
  const every =
    database && data ? everyTemplateOf(pages, database.id, data.setup)?.id === template.id : false;
  const repeats = data !== undefined && repeatOf(data.setup, template.id) !== null;
  return { database, every, repeats };
}

/** t("pages.templates.useForEvery"), for the "…" of a Database's Template. */
export function useEveryRowItem(template: Page): TreeMenuItem[] {
  const queryClient = useQueryClient();
  const { database, every } = useHomeOf(template);
  if (!database) return [];
  return [
    {
      label: t("pages.templates.useForEvery"),
      picked: every,
      run: () => void setEveryTemplate(queryClient, database.id, every ? null : template),
    },
  ];
}

function TemplateMenu({ template, edit }: { template: Page; edit: () => void }) {
  const queryClient = useQueryClient();
  const every = useEveryRowItem(template);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("shell.moreFor", { title: pageTitle(template) })}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <TreeDropdownItems
        items={[
          { label: t("common.edit"), run: edit },
          ...every,
          {
            label: t("shell.delete"),
            run: () => void deletePage(queryClient, template),
            separated: true,
          },
        ]}
      />
    </DropdownMenu>
  );
}

/** One in a list of them: a press starts from it. */
const line =
  "flex min-h-row min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-row outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground";

export function TemplateList({
  templates,
  every,
  onPage = false,
  start,
  edit,
  children,
}: {
  templates: readonly Page[];
  /** The one that every new row starts from. */
  every?: Page | undefined;
  /** It stands among a page's lists, whose rows are higher. */
  onPage?: boolean;
  start: (template: Page) => void;
  edit: (template: Page) => void;
  /** Further lines. */
  children?: ReactNode;
}) {
  return (
    <ul aria-label={t("pages.templates.title")} className="-mx-2 flex flex-col">
      {templates.map((template) => (
        <li
          key={template.id}
          className={cn(
            "flex items-center gap-0.5",
            onPage && "rounded-lg pr-1 font-medium hover:bg-accent",
          )}
        >
          <button
            type="button"
            className={cn(line, onPage && "min-h-list-row gap-2.5")}
            onClick={() => start(template)}
          >
            <PageIcon {...template} />
            <span className="min-w-0 flex-1 truncate text-strong">{pageTitle(template)}</span>
            {template.id === every?.id && (
              <span className="shrink-0 text-2xs text-muted-foreground">
                {t("pages.templates.forEvery")}
              </span>
            )}
          </button>
          <TemplateMenu template={template} edit={() => edit(template)} />
        </li>
      ))}
      {children}
    </ul>
  );
}

/** The same line for a start without one. */
export const EmptyLine = ({ icon, start }: { icon: ReactNode; start: () => void }) => (
  <li className="flex">
    <button type="button" className={line} onClick={start}>
      {icon}
      {t("pages.templates.empty")}
    </button>
  </li>
);

export const NewTemplateButton = ({
  size = "default",
  onClick,
}: {
  size?: "default" | "sm";
  onClick: () => void;
}) => (
  <Button
    variant="ghost"
    size={size}
    className={cn("-ml-2.5 self-start", size === "sm" && "touch:-ml-3.5")}
    onClick={onClick}
  >
    <Plus />
    {t("projects.newTemplate")}
  </Button>
);

/** A Project's Templates on its page. Without any it isn't there: a first one is made in the Project's "…". */
export function ProjectTemplates({ projectId }: { projectId: string }) {
  const router = useRouter();
  const templates = templatesOf(usePages() ?? [], { projectId });
  if (templates.length === 0) return null;
  const place = directlyIn(projectId);
  return (
    <PageSection title={t("pages.templates.title")}>
      <TemplateList
        onPage
        templates={templates}
        start={(template) => void newPage(router, place, { from: template.id })}
        edit={(template) => void router.navigate(pageLink(template))}
      />
      <NewTemplateButton onClick={() => void newTemplate(router, place)} />
    </PageSection>
  );
}

/** Over a Template that is open. */
export function TemplateLine({
  page,
  title,
  titleField,
  readOnly,
}: {
  page: Page;
  /** Its title as it is typed right now. */
  title: string;
  titleField: RefObject<HTMLTextAreaElement | null>;
  readOnly: boolean;
}) {
  const projects = useProjects() ?? [];
  const { database, every, repeats } = useHomeOf(page);
  if (!isTemplate(page)) return null;
  const home = database
    ? pageTitle(database)
    : projects.find(({ id }) => id === page.projectId)?.name;
  if (home === undefined) return null;
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg bg-card px-3 py-2 text-row wrap-anywhere">
      <p>
        {t(`pages.templates.${every ? "ofEvery" : "of"}`, { home })}{" "}
        {repeats ? t("pages.templates.madeStayRepeats") : t("pages.templates.madeStay")}
      </p>
      {database && (
        <div className="flex w-full flex-wrap items-start gap-2">
          <TemplateRepeat template={page} database={database} readOnly={readOnly} />
          <TemplateTitle title={title} database={database} field={titleField} readOnly={readOnly} />
        </div>
      )}
    </div>
  );
}

const Spinner = () => <LoaderCircle aria-hidden className="animate-spin" />;

/** How many have a button of their own; the others are in "More". */
const asButtons = 2;

/** On a Page without a text: the Templates it can start from, its Database's for a row, else its Project's. */
export function StartFrom({
  page,
  starts,
  started,
}: {
  page: Page;
  /** Called as one is pressed, before anything of it is there. */
  starts: () => void;
  /** Called once it is there, or with false when that failed. */
  started: (done: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState<string | null>(null);
  const isLate = useAfter(starting !== null, spinnerAfterMs);
  const pages = usePages() ?? [];
  const database = databaseOf(pages, page);
  const templates = templatesOf(
    pages,
    database ? { databaseId: database.id } : { projectId: page.projectId },
  );
  if (isTemplate(page) || templates.length === 0) return null;
  const start = (template: Page) => {
    setStarting(template.id);
    starts();
    void startFrom(queryClient, page, template).then((done) => {
      setStarting(null);
      started(done);
    });
  };
  const others = templates.slice(asButtons);
  const spins = (template: Page) => isLate && starting === template.id;
  return (
    <div
      role="group"
      aria-label={t("pages.templates.startFromOne")}
      className="flex w-full flex-wrap items-center gap-1.5 pl-2.5 touch:pl-4"
    >
      <span className="text-xs text-muted-foreground max-sm:basis-full">
        {t("pages.templates.startFrom")}
      </span>
      {templates.slice(0, asButtons).map((template) => (
        <Button
          key={template.id}
          variant="outline"
          size="sm"
          className="max-w-full min-w-0"
          disabled={starting !== null}
          onClick={() => start(template)}
        >
          {spins(template) ? <Spinner /> : <PageIcon {...template} />}
          <span className="truncate">{pageTitle(template)}</span>
        </Button>
      ))}
      {others.length > 0 && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              disabled={starting !== null}
              aria-label={t("pages.templates.moreTemplates")}
            >
              {t("pages.templates.more")}
              {others.some(spins) ? <Spinner /> : <ChevronDown />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {others.map((template) => (
              <DropdownMenuItem key={template.id} onSelect={() => start(template)}>
                <PageIcon {...template} />
                <span className="min-w-0 truncate">{pageTitle(template)}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
