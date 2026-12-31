// Links to Pages: those linked now, each the way to its Page, over a search in the
// Pages it may link to, with a new one last.

import { insideOf, pageTitle, rowsIn, type Page } from "@loom/contract";
import { listIn } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { Panel } from "@loom/ui/components/panel";
import { Withheld } from "@loom/ui/components/withheld";
import { touchSized } from "@loom/ui/lib/touch";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, X } from "lucide-react";
import { Fragment, useRef, useState, type ComponentProps, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { usePageNames } from "../../pages/linked.ts";
import { pagesToLink, whyNoNewPage } from "../../pages/linked-pages.ts";
import { PageIcon } from "../../pages/page-icon.tsx";
import { makePage, usePages } from "../../pages/pages-query.ts";
import { useProjects } from "../../projects/projects-query.ts";
import { pageLink } from "../../shell/links.ts";
import { workspacesQuery } from "../../workspaces/workspaces-query.ts";
import { valueNow } from "../database-query.ts";
import { goToValue } from "./from-value-to-value.ts";
import { PickList, type PickLine } from "./pick-list.tsx";
import type { ValueProps } from "./row-value.tsx";
import { ValueButton } from "./value-button.tsx";
import { wrapping } from "./wrapping.ts";

export function PagesValue(props: ValueProps) {
  const { value, label, spot, empty } = props;
  const [at, setAt] = useState<HTMLElement | null>(null);
  const nameOf = usePageNames();
  const linked = listIn(value);
  const close = () => flushSync(() => setAt(null));
  return (
    <>
      <ValueButton
        label={label}
        words={linked.map(nameOf).join(", ")}
        spot={spot}
        empty={empty}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        onClick={(event) => setAt(event.currentTarget)}
      >
        {linked.length > 0 &&
          linked.map((id, index) => (
            <Fragment key={id}>
              {index > 0 && " "}
              <span className="mr-1.5 flex min-w-0 items-center gap-1.5 last:mr-0 [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
                <PageName id={id} />
              </span>
            </Fragment>
          ))}
      </ValueButton>
      {at && (
        <PagesPanel
          {...props}
          at={at}
          close={close}
          onTab={(by) => {
            close();
            goToValue(spot, by);
          }}
        />
      )}
    </>
  );
}

type Held = Pick<ValueProps, "row" | "property" | "value" | "label" | "keep" | "inSetup">;

/** Where the links of a row are picked, at what opened it. */
export const PagesPanel = ({
  at,
  close,
  onTab,
  ...held
}: Held & Pick<ComponentProps<typeof Panel>, "onTab"> & { at: HTMLElement; close: () => void }) => (
  <Panel
    open
    kind="value"
    anchor={at}
    title={held.property.name}
    label={held.label}
    onClose={close}
    onTab={onTab}
  >
    <Pages {...held} linked={listIn(held.value)} close={close} />
  </Panel>
);

/** What a Page is called now, with its icon; of one in the Trash too. */
function PageName({ id }: { id: string }) {
  const nameOf = usePageNames();
  const page = usePages()?.find((each) => each.id === id);
  return (
    <>
      <PageIcon icon={null} {...page} />
      <span className={cn("truncate", wrapping)}>{nameOf(id)}</span>
    </>
  );
}

function Pages({
  row,
  property,
  label,
  keep,
  linked,
  close,
  inSetup,
}: Held & { linked: readonly string[]; close: () => void }) {
  const queryClient = useQueryClient();
  const nameOf = usePageNames();
  const pages = usePages() ?? [];
  const projects = useProjects() ?? [];
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const { linksTo, single } = property;
  const home = linksTo === undefined ? undefined : pages.find(({ id }) => id === linksTo);
  const from = (linksTo === undefined ? pages : rowsIn(pages, { id: linksTo })).filter(
    ({ id }) => !linked.includes(id),
  );
  /** Where a new one goes: into the one Database it may link to, or else into this row. */
  const into = linksTo === undefined && !inSetup ? row : home;
  const withheld = whyNoNewPage(workspaces, into);
  const inside = useRef<HTMLDivElement>(null);
  const field = () => inside.current?.querySelector<HTMLElement>("input") ?? null;
  /** Shift+Tab goes up from the field to those linked now, and Tab down again; else both leave. */
  const byTab = (event: KeyboardEvent) => {
    if (event.key !== "Tab") return;
    const all = [...(inside.current?.querySelectorAll<HTMLElement>("li a, li button") ?? [])];
    const stops = [...all, field()];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const next = at === -1 ? undefined : stops[at + (event.shiftKey ? -1 : 1)];
    if (!next) return;
    event.preventDefault();
    // The panel would send it round, or on to the next value.
    event.stopPropagation();
    next.focus();
  };
  const takeOut = (id: string) => {
    const left = linked.filter((each) => each !== id);
    keep(left.length > 0 ? left : null);
    // What was pressed goes with it. A thumb gets no keyboard for that.
    if (!touchSized()) field()?.focus();
  };
  const link = (id: string, beside: readonly string[]) => {
    keep(single ? [id] : [...beside, id]);
    if (single) close();
  };
  const make = async (title: string) => {
    const made = await makePage(queryClient, insideOf(into!), { title });
    if (!made) return;
    // Another one may have been picked meanwhile.
    link(made.id, listIn(inSetup ? inSetup.now() : valueNow(queryClient, row, property)));
  };
  /** Of another Project it says which. */
  const projectOf = ({ projectId }: Page) =>
    projectId === row.projectId ? undefined : projects.find(({ id }) => id === projectId)?.name;
  const linesFor = (words: string): PickLine[] => {
    const name = words
      ? t("databases.cell.newPageCalled", { name: words })
      : t("databases.cell.newPage");
    return [
      ...pagesToLink(from, words, {
        projectId: row.projectId,
        except: row.id,
        template: row.template,
      }).map((page) => ({
        id: page.id,
        show: <Found page={page} project={projectOf(page)} />,
        run: () => link(page.id, linked),
      })),
      ...(into
        ? [
            {
              id: "new",
              apart: true,
              disabled: withheld !== null,
              show: (
                <>
                  <Plus aria-hidden />
                  {withheld === null ? (
                    <span className="truncate">{name}</span>
                  ) : (
                    <Withheld why={withheld}>{name}</Withheld>
                  )}
                </>
              ),
              run: () => void make(words),
            },
          ]
        : []),
    ];
  };
  return (
    <div ref={inside} className="flex flex-col gap-1.5" onKeyDown={byTab}>
      {linked.length > 0 && (
        <ul
          aria-label={t("databases.cell.linked")}
          className="-mx-2 flex flex-col border-b px-2 pb-1.5"
        >
          {linked.map((id) => (
            <li key={id} className="flex items-center">
              <Link
                {...pageLink({ id })}
                onClick={close}
                className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-strong outline-none hover:bg-accent [&>:last-child]:underline [&>:last-child]:decoration-current/35 [&>:last-child]:underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring touch:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0"
              >
                <PageName id={id} />
              </Link>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("databases.cell.takeOutPage", { page: nameOf(id) })}
                title={t("databases.cell.takeOut")}
                onClick={() => takeOut(id)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <PickList
        label={label}
        placeholder={
          home
            ? t("databases.cell.findPageIn", { home: pageTitle(home) })
            : t("databases.cell.findPage")
        }
        nothing={t("databases.cell.noPage")}
        linesFor={linesFor}
        takeLast={linked.length > 0 ? () => takeOut(linked.at(-1)!) : undefined}
      />
    </div>
  );
}

function Found({ page, project }: { page: Page; project: string | undefined }) {
  return (
    <>
      <PageIcon {...page} />
      <span className="min-w-0 flex-1 truncate">{pageTitle(page)}</span>
      {project && (
        <span className="max-w-28 shrink-0 truncate text-2xs text-muted-foreground">{project}</span>
      )}
    </>
  );
}
