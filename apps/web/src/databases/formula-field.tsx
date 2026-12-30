// A Formula's line in its Property's panel: typed with suggestions at the caret, and
// under it what it gives for a real row, or what is wrong with it. Nothing of it counts
// before it works and is saved; leaving the panel saves one that works, and stays at one
// that doesn't.

import { Filled, slot } from "../filled.tsx";
import { pageTitle, rowsIn, type Property, type PropertyFit } from "@loom/contract";
import { databasesRead, typeGiven, valueInWords, type Gives } from "@loom/databases";
import type { Formula, Suggestion, Suggestions } from "@loom/formula";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { MarkedTextarea } from "@loom/ui/components/textarea";
import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { usePageNames } from "../pages/linked.ts";
import { usePages } from "../pages/pages-query.ts";
import { restore, useRestoring } from "../trash/deleting.ts";
import { AskFirst, misfitsInWords } from "./ask-first.tsx";
import { useWayBack, type Broken } from "./broken-formula.tsx";
import { useDatabase, useToday, type OpenDatabase } from "./database-query.ts";

const presses = ["pointerdown", "pointerup", "pointercancel"] as const;

/** Goes on once a press that is under way has done what it does. */
function oncePressed(isPressing: boolean, goOn: () => void): void {
  const over = () => void setTimeout(goOn);
  if (isPressing) window.addEventListener("pointerup", over, { once: true });
  else over();
}

/** Asked before what is in a panel goes: whether it may. */
export type Guard = (by: "esc" | "leaving") => boolean;

export function FormulaField({
  databaseId,
  database: { formulas },
  property,
  rowId,
  typed,
  onTyped,
  withheld = false,
  broken,
  asks,
  guard,
  save,
  drop,
}: {
  databaseId: string;
  database: OpenDatabase;
  /** None for a new one. */
  property?: Property;
  /** The row it is tried on; without one that is there, the first there is. */
  rowId: string | undefined;
  /** The line as the person has it now; null while they changed nothing. */
  typed: string | null;
  onTyped: (line: string | null) => void;
  /** Something else keeps it from being saved, and says so itself. */
  withheld?: boolean;
  /** The one that is kept doesn't work any more. */
  broken?: Broken | undefined;
  /** What taking it back would empty, when the panel opens with that question. */
  asks?: PropertyFit | undefined;
  guard: RefObject<Guard | null>;
  save: (formula: Formula, by: "save" | "leaving") => void;
  /** What Cancel does with a new one. One that is there is what it was again. */
  drop?: () => void;
}) {
  const own = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  /** Where something is typed right now; null while nothing is suggested. */
  const [caret, setCaret] = useState<number | null>(null);
  const [at, setAt] = useState(0);

  const place = { database: databaseId, ...(property ? { property: property.id } : {}) };
  const kept = property ? formulas.of(property.id) : undefined;
  const line = typed ?? kept?.line ?? "";
  const { formula, problem } = typed === null && kept ? kept : formulas.read(line, place);
  const { items, call }: Suggestions =
    caret === null ? { items: [] } : formulas.suggest(line, caret, place);
  const back = useWayBack(typed === null ? broken : undefined);
  const [asked, setAsked] = useState(asks ?? null);
  const here = Math.min(at, items.length - 1);
  // The word at the end isn't wrong before it is typed.
  const unfinished = items.length > 0 && problem !== undefined && problem.to >= line.length;
  const wrong = line.trim() === "" || unfinished ? undefined : problem;
  const isChanged = typed !== null && typed.trim() !== "" && typed.trim() !== kept?.line;
  const ready = isChanged && !withheld ? formula : undefined;

  const suggestFrom = (next: number | null) => {
    setCaret(next);
    setAt(0);
  };
  const isPressing = useRef(false);
  useEffect(() => {
    const press = ({ type }: PointerEvent) => (isPressing.current = type === "pointerdown");
    for (const type of presses) window.addEventListener(type, press, true);
    return () => {
      for (const type of presses) window.removeEventListener(type, press, true);
    };
  }, []);
  /** Without the field nothing is suggested, but what is being pressed stays under the pointer. */
  const onBlur = () =>
    oncePressed(isPressing.current, () => {
      if (document.activeElement !== field.current) suggestFrom(null);
    });
  /** Where the caret goes once a suggestion stands in the line. */
  const placed = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (placed.current === null) return;
    field.current?.setSelectionRange(placed.current, placed.current);
    placed.current = null;
  });
  useLayoutEffect(() => {
    guard.current = (by) => {
      if (by === "esc") {
        if (items.length === 0) return true;
        suggestFrom(null);
        return false;
      }
      if (!isChanged) return true;
      if (ready) {
        save(ready, "leaving");
        return true;
      }
      // What is wrong says so, in place of what is suggested; a thumb gets no keyboard for it.
      suggestFrom(null);
      if (!withheld && !touchSized()) field.current?.focus();
      return false;
    };
    return () => {
      guard.current = null;
    };
  });

  const take = ({ from, to, text, caret: into }: Suggestion) => {
    const words = field.current!;
    words.focus();
    words.setSelectionRange(from, to);
    // Typed for the person, so that the field's own Undo takes it back.
    if (!document.execCommand("insertText", false, text)) {
      onTyped(line.slice(0, from) + text + line.slice(to));
    }
    suggestFrom(from + into);
    placed.current = from + into;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const { key } = event;
    const by = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    const suggested = items[here];
    if (by && suggested) {
      event.preventDefault();
      setAt((here + by + items.length) % items.length);
    } else if (suggested && (key === "Enter" || (key === "Tab" && !event.shiftKey))) {
      event.preventDefault();
      take(suggested);
    } else if (key === "Enter") {
      event.preventDefault();
      if (ready) save(ready, "save");
    } else if (/^(Arrow|Home$|End$)/.test(key)) {
      // Suggestions are for what is typed.
      suggestFrom(null);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <MarkedTextarea
        ref={field}
        // A thumb came to look at it first, as at any other in a panel.
        autoFocus={!touchSized()}
        aria-label={t("databases.types.formula")}
        aria-autocomplete="list"
        aria-describedby={`${own}says`}
        aria-invalid={wrong !== undefined || undefined}
        {...(items.length > 0
          ? { "aria-controls": `${own}list`, "aria-activedescendant": `${own}${here}` }
          : {})}
        placeholder={t("databases.setup.formula.example")}
        value={line}
        marked={wrong}
        onChange={({ target }) => {
          onTyped(target.value.replaceAll(/\s*\n\s*/g, " "));
          suggestFrom(target.selectionStart);
        }}
        onClick={({ currentTarget }) => suggestFrom(currentTarget.selectionStart)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
      {items.length > 0 && (
        <SuggestionList id={own} items={items} at={here} onPoint={setAt} onPick={take} />
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-2">
        <p
          id={`${own}says`}
          aria-live="polite"
          className="min-w-40 flex-1 px-1 wrap-anywhere text-muted-foreground"
        >
          {wrong ? (
            <span className="text-destructive">
              {/* What is kept says the same as its sign does. */}
              {(typed === null && broken?.why) || wrong.message}
            </span>
          ) : formula && !unfinished ? (
            <Tried databaseId={databaseId} rowId={rowId} formula={formula} property={property} />
          ) : call ? (
            <Signature call={call} />
          ) : (
            line.trim() === "" && items.length === 0 && t("databases.setup.formula.hint")
          )}
        </p>
        {typed !== null && wrong?.deleted && (
          <Restore id={wrong.deleted.property ?? wrong.deleted.database} />
        )}
        {back && !asked && (
          <Button
            variant="outline"
            size="sm"
            disabled={back.waiting}
            onClick={() => void back.go().then(setAsked)}
          >
            {back.label}
          </Button>
        )}
        {isChanged && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (drop) return drop();
              onTyped(null);
              if (!touchSized()) field.current?.focus();
            }}
          >
            {t("common.cancel")}
          </Button>
        )}
        <Button size="sm" disabled={!ready} onClick={() => ready && save(ready, "save")}>
          {t("common.save")}
        </Button>
      </div>
      {back && asked && (
        <AskFirst
          label={`${back.label}?`}
          goOn={back.label}
          waiting={back.waiting}
          cancel={() => {
            setAsked(null);
            if (!touchSized()) field.current?.focus();
          }}
          change={() => void back.go(asked.misfits).then(setAsked)}
        >
          <p>
            {misfitsInWords(asked, broken?.changed?.called)}{" "}
            {t("databases.setup.asIsToTrash", { count: asked.misfits })}
          </p>
        </AskFirst>
      )}
    </div>
  );
}

function SuggestionList({
  id,
  items,
  at,
  onPoint,
  onPick,
}: {
  id: string;
  items: readonly Suggestion[];
  at: number;
  onPoint: (at: number) => void;
  onPick: (item: Suggestion) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [at, items]);
  return (
    <div
      ref={list}
      id={`${id}list`}
      role="listbox"
      aria-label={t("databases.setup.formula.suggestions")}
      // It can scroll. Tab never gets here: in the line it takes one, as Enter does.
      tabIndex={0}
      className="-mx-1 max-h-54 overflow-y-auto overscroll-contain outline-none"
      // Keeps the caret, and a phone's keyboard, where they are.
      onMouseDown={(event) => event.preventDefault()}
    >
      {items.map((item, index) => (
        <div
          key={`${item.is} ${item.name} ${item.about}`}
          id={`${id}${index}`}
          role="option"
          aria-selected={index === at}
          className={cn(
            "flex min-h-row cursor-default rounded-lg px-2 aria-selected:chosen-row",
            // What a function does is a sentence, which has a line of its own.
            item.is === "function" ? "flex-col justify-center py-1" : "items-center gap-3",
          )}
          onMouseMove={() => index !== at && onPoint(index)}
          onClick={() => onPick(item)}
        >
          <span className={cn("truncate", item.is !== "function" && "max-w-3/5 shrink-0")}>
            {item.name}
          </span>
          <span
            className={cn(
              "text-xs text-muted-foreground",
              item.is !== "function" && "ml-auto truncate",
            )}
          >
            {item.about}
          </span>
        </div>
      ))}
    </div>
  );
}

/** What a line gives for a row that is there. */
function Tried({
  databaseId,
  rowId,
  formula,
  property,
}: {
  databaseId: string;
  rowId: string | undefined;
  formula: Formula;
  property: Property | undefined;
}): ReactNode {
  const titleOf = usePageNames();
  const today = useToday();
  // The line may lead where none that is kept does.
  const database = useDatabase(databaseId, databasesRead(formula));
  const rows = rowsIn(usePages() ?? [], { id: databaseId });
  const row = rows.find(({ id }) => id === rowId) ?? rows[0];
  if (!row) return t("databases.setup.formula.noRow");
  const given = database?.give(formula, row.id);
  const shownAs: Property & Gives = {
    ...(property ?? { id: "", position: 0, name: "", deleted: false }),
    type: "formula",
    gives: typeGiven(formula),
  };
  if (given && "waits" in given && given.waits) return given.why;
  const words = !given
    ? "…"
    : "error" in given
      ? given.error
      : valueInWords(shownAs, given.value, { today, titleOf, whole: true });
  return (
    <>
      <Filled text={t("databases.setup.formula.gives", { row: pageTitle(row), value: slot })}>
        <span className="font-medium text-strong">
          {words || t("databases.setup.formula.nothing")}
        </span>
      </Filled>
      {given && "error" in given && `. ${given.why}`}
    </>
  );
}

/** What the function around the caret takes, and what it is at: "ROUND(number, digits)". */
function Signature({ call: { of, argument } }: { call: NonNullable<Suggestions["call"]> }) {
  return (
    <span className="font-mono text-code">
      {of.name}(
      {of.arguments.map(({ name, repeats }, index) => (
        <Fragment key={index}>
          {index > 0 && ", "}
          <span className={index === argument ? "text-strong" : undefined}>{name()}</span>
          {repeats && index === of.arguments.length - 1 && ", …"}
        </Fragment>
      ))}
      )
    </span>
  );
}

function Restore({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const restoring = useRestoring(id);
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={restoring}
      onClick={() => void restore(queryClient, id)}
    >
      {t("trash.restore")}
    </Button>
  );
}
