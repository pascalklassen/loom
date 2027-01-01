// A button for new rows in a Page's text (database-block.tsx). A press asks for a few values
// in a panel at the button and adds a row to its Database; one that asks for nothing adds it
// at once. "…" beside it sets up what it says, what it asks for and which Template the rows
// start from.

import { everyTemplateOf, pageTitle, templatesOf, titleColumn, type Page } from "@loom/contract";
import type { Day, NewRowSettings, Property, QuickValue, RowValues } from "@loom/contract";
import { newRowAsks, newRowGiven, newRowLabel, newRowStart } from "@loom/databases";
import { listed, t } from "@loom/language";
import { newRowIn, type NewRowAttrs } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Panel } from "@loom/ui/components/panel";
import { cn } from "@loom/ui/lib/class-names";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import type { ReactNodeViewProps } from "@tiptap/react";
import { Ellipsis, LoaderCircle, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { openToday, useDailyNotes } from "../daily-notes/daily-notes-query.ts";
import { useDatabase, useToday, type OpenDatabase } from "../databases/database-query.ts";
import { makeRow } from "../databases/row-changes.ts";
import { RowFields, typedInField } from "../quick-note/row-fields.tsx";
import { troubleIn, type TypedValues } from "../quick-note/row-values.ts";
import { TreeDropdownItems } from "../shell/tree-menu.tsx";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import {
  blockMore,
  changeBlock,
  DatabaseBlock,
  DatabaseName,
  firstLine,
  Said,
  useBlockPlace,
  useWhyNoRows,
} from "./database-block.tsx";
import { NewRowSetup } from "./new-row-setup.tsx";
import { usePages } from "./pages-query.ts";

export function NewRowBlockView(block: ReactNodeViewProps) {
  const { editor, node, getPos } = block;
  const button = newRowIn(node)!;
  return (
    <DatabaseBlock
      block={block}
      what="button"
      inWords={(database) => <InWords database={database} button={button} />}
    >
      {(database) => <Shown editor={editor} getPos={getPos} database={database} button={button} />}
    </DatabaseBlock>
  );
}

/** "Asks for Amount and Title" */
function asksOf({ setup }: OpenDatabase, button: NewRowAttrs): string {
  const asks = newRowAsks(setup, button).map(({ name }) => name);
  return asks.length > 0
    ? t("pages.newRow.asksFor", { names: listed(asks) })
    : t("pages.newRow.asksNothing");
}

/** What it is, where nothing is pressed: in a chat, and where a change took it away. */
function InWords({ database: page, button }: { database: Page; button: NewRowAttrs }) {
  const database = useDatabase(page.id);
  return (
    <div className="flex flex-col items-start gap-0.5">
      <DatabaseName database={page} />
      {database && (
        <Said>
          {t("pages.newRow.inWords", {
            label: newRowLabel(button, page),
            asks: asksOf(database, button),
          })}
        </Said>
      )}
    </div>
  );
}

function Shown({
  editor,
  getPos,
  database: page,
  button,
}: Pick<ReactNodeViewProps, "editor" | "getPos"> & { database: Page; button: NewRowAttrs }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const database = useDatabase(page.id);
  const today = useToday();
  const keepsDailyNotes = useDailyNotes()?.databaseId === page.id;
  const templates = templatesOf(usePages() ?? [], { databaseId: page.id });
  const { editable, usable, items } = useBlockPlace({ editor, getPos });
  const why = useWhyNoRows(page);
  const more = useRef<HTMLButtonElement>(null);
  /** Where its panel stands, while that is open. */
  const [askingAt, setAskingAt] = useState<HTMLElement | null>(null);
  const [setupAt, setSetupAt] = useState<HTMLElement | null>(null);
  /** What was typed and isn't a row yet: it is there again when the panel was closed over it. */
  const [typed, setTyped] = useState<TypedValues>({});
  const [adding, setAdding] = useState(false);
  const spinner = useAfter(adding, spinnerAfterMs);

  const label = newRowLabel(button, page);
  const asks = database ? newRowAsks(database.setup, button) : [];
  const every = database && everyTemplateOf(templates, page.id, database.setup);
  const template = templates.find(({ id }) => id === button.template) ?? every ?? null;
  const held = database && template ? database.valuesOf(template.id) : {};

  const add = async () => {
    if (!today || adding) return;
    const { title, values } = newRowGiven(asks, typed, held, today);
    setAdding(true);
    const row = await makeRow(queryClient, page, title, {
      template,
      values,
      says: (made) =>
        made.title.trim()
          ? t("pages.newRow.added", { title: pageTitle(made), database: pageTitle(page) })
          : t("pages.newRow.addedUntitled", { database: pageTitle(page) }),
    });
    setAdding(false);
    if (!row) return;
    setTyped({});
    setAskingAt(null);
  };
  const change = (patch: Partial<NewRowSettings>) =>
    changeBlock({ editor, getPos }, (tr, { from }) => {
      for (const [name, value] of Object.entries(patch)) tr.setNodeAttribute(from, name, value);
    });
  return (
    <div aria-busy={!database || !today || undefined} className="flex flex-col gap-1">
      <div {...firstLine} className="flex min-w-0 items-center gap-1">
        <Button
          variant="own"
          className="min-w-0 shrink"
          disabled={!database || !today || !usable || why !== null || (adding && !askingAt)}
          aria-haspopup={asks.length > 0 && !keepsDailyNotes ? "dialog" : undefined}
          aria-expanded={asks.length > 0 && !keepsDailyNotes ? askingAt !== null : undefined}
          onClick={({ currentTarget }) => {
            // A day has at most one note.
            if (keepsDailyNotes) void openToday(router);
            else if (asks.length > 0) setAskingAt(currentTarget);
            else void add();
          }}
        >
          {spinner && !askingAt ? <LoaderCircle className="animate-spin" /> : <Plus />}
          <span className="truncate">{label}</span>
        </Button>
        {editable && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                ref={more}
                variant="ghost"
                size="icon-sm"
                {...blockMore}
                aria-label={t("pages.newRow.moreFor", { label })}
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <TreeDropdownItems
              items={[
                { label: t("pages.newRow.setUp"), run: () => setSetupAt(more.current) },
                ...items,
              ]}
            />
          </DropdownMenu>
        )}
      </div>
      {!usable && database && <Said>{asksOf(database, button)}</Said>}
      {usable && why && <Said>{t(`pages.newRow.${why}`)}</Said>}
      {today && (
        <Panel
          open={askingAt !== null}
          anchor={askingAt}
          title={label}
          kind="lines"
          onClose={() => setAskingAt(null)}
        >
          <Asked
            {...{ asks, typed, held, today, adding }}
            spinner={spinner}
            keep={(value) => setTyped((now) => ({ ...now, [value.property]: value }))}
            add={() => void add()}
          />
        </Panel>
      )}
      {database && (
        <NewRowSetup
          at={setupAt}
          close={() => setSetupAt(null)}
          {...{ button, setup: database.setup, database: page, templates, every, change }}
        />
      )}
    </div>
  );
}

/** What the row gets: Enter goes on to the next field, and adds the row in the last one. */
function Asked({
  asks,
  typed,
  held,
  today,
  adding,
  spinner,
  keep,
  add,
}: {
  asks: readonly Property[];
  typed: TypedValues;
  /** What its Template holds. */
  held: RowValues;
  today: Day;
  adding: boolean;
  spinner: boolean;
  keep: (value: QuickValue) => void;
  add: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  /** Add was pressed with these values, some of which can't be read. */
  const [checked, setChecked] = useState<TypedValues | null>(null);
  const valueOf = (property: Property) => typed[property.id] ?? newRowStart(property, held, today);
  useEffect(() => {
    // The first that is typed in: what is picked has a value to start from.
    const field =
      form.current!.querySelector<HTMLElement>(typedInField) ??
      form.current!.querySelector("button");
    field?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      ref={form}
      className="flex flex-col gap-3 px-1 pt-0.5"
      onSubmit={(event) => {
        event.preventDefault();
        const isWrong = asks.some(
          (each) => each.id !== titleColumn && troubleIn(each, valueOf(each), today) !== null,
        );
        if (!isWrong) return add();
        flushSync(() => setChecked(typed));
        form.current!.querySelector<HTMLElement>("input[aria-invalid]")?.focus();
      }}
    >
      <RowFields
        asks={asks}
        today={today}
        disabled={adding}
        areChecked={checked === typed}
        valueOf={valueOf}
        keep={keep}
      />
      <Button type="submit" size="sm" className="self-end" disabled={adding}>
        <span className="grid place-items-center">
          <span className={cn("col-start-1 row-start-1", spinner && "opacity-0")}>
            {t("pages.newRow.add")}
          </span>
          {spinner && <LoaderCircle aria-hidden className="col-start-1 row-start-1 animate-spin" />}
        </span>
      </Button>
    </form>
  );
}
