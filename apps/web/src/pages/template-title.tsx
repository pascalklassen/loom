// In the line on a Database's Template: what its title takes from each new row, and the
// menu that puts such a value there. One typed by hand counts the same.

import type { Page, Property } from "@loom/contract";
import { blankFor, blanksIn, fillsIn, monthBlankFor, shownType } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { Braces, ChevronDown } from "lucide-react";
import type { RefObject } from "react";
import { useDatabase } from "../databases/database-query.ts";
import { TypeSign } from "../databases/property-types.tsx";

export function TemplateTitle({
  title,
  database,
  field,
  readOnly,
}: {
  /** As it stands in the field right now. */
  title: string;
  database: Page;
  field: RefObject<HTMLTextAreaElement | null>;
  readOnly: boolean;
}) {
  const known = useDatabase(database.id);
  if (!known) return null;
  const { setup, formulas } = known;
  const blanks = blanksIn(title, { id: database.id, setup, formulas });
  const lost = blanks.filter((blank) => !fillsIn(blank));
  const values = setup.properties.filter(({ deleted, type }) => !deleted && type !== "button");
  const mayAdd = !readOnly && values.length > 0;
  if (blanks.length === 0 && !mayAdd) return null;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 touch:gap-y-2",
        blanks.length > 0 && "basis-full",
      )}
    >
      {blanks.length > 0 && (
        <div className="flex min-w-0 flex-1 basis-56 items-start gap-1.5 text-strong">
          <Braces aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div role="status">
            {lost.length < blanks.length && (
              <p>{t("pages.templates.fillsIn", { braces: "{ }" })}</p>
            )}
            {lost.map(({ written, trouble }, index) => (
              <p key={index} className="text-destructive">
                {t("pages.templates.staysAsItIs", { written })} {trouble}
              </p>
            ))}
          </div>
        </div>
      )}
      {mayAdd && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              {blanks.length === 0 && <Braces />}
              {t("pages.templates.valueInTitle")}
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-w-72">
            {values
              .flatMap((property) => linesFor(property))
              .map(({ name, type, blank }) => (
                <DropdownMenuItem key={blank} onSelect={() => putInto(field.current, blank)}>
                  <TypeSign type={type} />
                  <span className="min-w-0 truncate">{name}</span>
                </DropdownMenuItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** A Date is there as its month too: what comes every month is called by that. */
function linesFor(property: Property) {
  const { name, type } = property;
  const day = { name, type, blank: blankFor(property) };
  if (shownType(property) !== "date") return [day];
  return [
    day,
    { name: t("pages.templates.monthOf", { name }), type, blank: monthBlankFor(property) },
  ];
}

/** Types it for the person where the caret was, with a space after a word. */
function putInto(field: HTMLTextAreaElement | null, blank: string) {
  if (!field) return;
  const { selectionStart: from, selectionEnd: to, value } = field;
  const isAfterWord = from > 0 && !/[\s([{"“/-]/.test(value[from - 1]!);
  field.focus();
  field.setSelectionRange(from, to);
  // Typed, so that the field's own Undo takes it back.
  document.execCommand("insertText", false, (isAfterWord ? " " : "") + blank);
}
