// What a Page says about repeating: a Template when it makes a row by itself, with the way
// to change that, and such a row which Template it is from.

import { Filled, slot } from "../filled.tsx";
import { databaseOf, isTemplate, pageTitle, type Page } from "@loom/contract";
import { dayInWords, repeatInWords, repeatNames, repeatOf } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { cn } from "@loom/ui/lib/class-names";
import { useQuery } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { useDailyNotes } from "../daily-notes/daily-notes-query.ts";
import { useDatabaseNow, useOtherDatabases, useToday } from "../databases/database-query.ts";
import { LoomLink } from "../pages/page-link.tsx";
import { usePages } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { thereIn } from "./repeat-each.tsx";
import { askRepeat } from "./repeat-store.ts";

/** In the line on a Database's Template. Nothing where it can't repeat. */
export function TemplateRepeat({
  template,
  database,
  readOnly,
}: {
  template: Page;
  database: Page;
  readOnly: boolean;
}) {
  const known = useDatabaseNow(database.id);
  const today = useToday();
  const daily = useDailyNotes();
  const others = useOtherDatabases(database.id);
  if (!known || !today || database.template !== undefined) return null;
  if (!daily || daily.databaseId === database.id) return null;
  const repeat = repeatOf(known.setup, template.id);
  if (!repeat && readOnly) return null;
  const names = repeat
    ? repeatNames(repeat, known.setup, thereIn(known.setup, repeat, others))
    : undefined;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 touch:gap-y-2",
        repeat && "basis-full",
      )}
    >
      {repeat && (
        <p className="flex min-w-0 flex-1 basis-56 items-start gap-1.5 text-strong">
          <Repeat aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>
            {t("repeats.panel.repeatsLine", { when: repeatInWords(repeat, today, names) })}
          </span>
        </p>
      )}
      {!readOnly && (
        <Button
          variant="outline"
          size="sm"
          aria-haspopup="dialog"
          onClick={() => askRepeat(template.id)}
        >
          {!repeat && <Repeat />}
          {repeat ? t("repeats.panel.change") : t("repeats.panel.ask")}
        </Button>
      )}
    </div>
  );
}

const madeByQuery = (pageId: string) =>
  orpc.database.madeBy.queryOptions({ input: { pageId }, staleTime: Infinity });

/** Over a row that its Template made by itself, as long as that is there. */
export function MadeByItself({ page }: { page: Page }) {
  const pages = usePages() ?? [];
  const isRow = databaseOf(pages, page) !== undefined && !isTemplate(page);
  const { data } = useQuery({ ...madeByQuery(page.id), enabled: isRow });
  const today = useToday();
  const template = pages.find(({ id }) => id === data?.template);
  if (!data || !template || !today) return null;
  return (
    <p className="text-xs text-muted-foreground wrap-anywhere">
      <Filled
        text={t("repeats.panel.madeByItself", {
          day: dayInWords(data.day, today),
          template: slot,
        })}
      >
        <LoomLink to={{ kind: "page", id: template.id }}>{pageTitle(template)}</LoomLink>
      </Filled>
    </p>
  );
}
