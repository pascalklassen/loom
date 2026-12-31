// The Quick note box: words, links, photos and files that become a line in the day's
// note, a Task or a row. It has nothing of what it stands in, so that it can stand elsewhere
// than in the shell's dialog (quick-note-dialog.tsx), and is told what to do it with.

import { longDay, addDays, newProperty } from "@loom/databases";
import type { Day, Page, Property, TaskDatabase } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Kbd } from "@loom/ui/components/kbd";
import { MessageBox, MessageBoxBar } from "@loom/ui/components/message-box";
import { Textarea } from "@loom/ui/components/textarea";
import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { LoaderCircle } from "lucide-react";
import {
  use,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { useShallow } from "zustand/react/shallow";
import { AttachmentServerContext } from "../attachments/attachment-server.ts";
import { useSending } from "../attachments/sending.ts";
import { AttachFiles, ChipList } from "../chats/chip-list.tsx";
import { quickNoteKey, useComposerStore } from "../chats/composer-store.ts";
import { attachmentsOf } from "../chats/context-chips.ts";
import { useContextDrop } from "../chats/context-drop.ts";
import { filesIn, useAddFiles } from "../chats/message-files.ts";
import { Picker } from "../databases/picker.tsx";
import { ariaShortcut, formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { asSentence } from "../words.ts";
import { ownDropAttribute } from "../workbench/drops.ts";
import { DayButton } from "./day-button.tsx";
import {
  goesInto,
  hasSomething,
  useQuickNote,
  type Outcome,
  type QuickKind,
  type QuickPlaces,
} from "./quick-note-store.ts";
import { RowFields } from "./row-fields.tsx";
import { misfitInWords, standsIn, troubleIn, valuesOf } from "./row-values.ts";
import { saveQuickNote, type SavedInto, type WriteQuickNote } from "./save-quick-note.ts";
import { FirstSettle } from "./first-settle.tsx";

export interface QuickNoteBoxProps {
  /** The Databases a Task or a row can go to; undefined until they are known. */
  places: QuickPlaces | undefined;
  /** By the computer's clock, or that of a phone it can't be asked from; undefined until it is known. */
  today: Day | undefined;
  write: WriteQuickNote;
  /** Shows the note, the Task or the row that was written. Without it, there is no way there. */
  onOpen?: (page: Page) => void;
  /** Takes the focus as it appears. */
  autoFocus?: boolean;
  /** Its field is as tall as there is room, as in a window of its own. */
  fills?: boolean;
  /** Of what it asks before it can save, under what heads the place it stands in. */
  heading?: "h2" | "h3";
}

export function QuickNoteBox({
  places,
  today,
  write,
  onOpen,
  autoFocus,
  fills,
  heading,
}: QuickNoteBoxProps) {
  const text = useComposerStore((state) => state.words[quickNoteKey]) ?? "";
  const chips = useComposerStore((state) => state.chips[quickNoteKey]);
  const isAdding = useComposerStore((state) => Boolean(state.adding[quickNoteKey]?.length));
  const { as, databaseId, due, rowDatabaseId, values, tried, saving, outcome } = useQuickNote();
  const server = use(AttachmentServerContext);
  const field = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);
  /** Save was pressed with this in a row's fields, some of which can't be read. */
  const [checked, setChecked] = useState<typeof values | null>(null);
  const addFiles = useAddFiles(quickNoteKey, false);
  const drop = useContextDrop(quickNoteKey, false);
  const platform = detectPlatform();

  const files = attachmentsOf(chips ?? []);
  const isWritten = hasSomething({ text, files });
  const databases = places?.databases ?? [];
  const rows = places?.rows.databases ?? [];
  // One that this device can't name: Loom says later whether it still takes Tasks, or rows.
  const unnamedOf = (picked: string | null) => (places?.areUnknown ? picked : null);
  const [unnamed, unnamedRow] = [unnamedOf(databaseId), unnamedOf(rowDatabaseId)];
  const canBe = {
    note: true,
    task: databases.length > 0 || unnamed !== null,
    row: rows.length > 0 || unnamedRow !== null,
  };
  // One that was written as a Task or a row stays one until it is known where that can go.
  const is: QuickKind = places === undefined || canBe[as] ? as : "note";
  const database = places && goesInto(places, databaseId);
  const row = places && goesInto(places.rows, rowDatabaseId);
  // That it has a due date is known from the day that was picked, also once that is cleared.
  const [hadDay, setHadDay] = useState<string | null>(null);
  if (unnamed !== null && due !== null && hadDay !== unnamed) setHadDay(unnamed);
  /** One that waited can hold what its Database asks for no more: that goes along all the same. */
  const rowValues = ({ id, asks }: { id: string; asks: Property[] }, day: Day) => {
    const before = tried?.row?.databaseId === id ? tried.row.values : [];
    const others = before.filter(({ property }) => !asks.some((each) => each.id === property));
    return [
      ...valuesOf(values, asks, day),
      ...others.flatMap(({ property }) => values[property] ?? []),
    ];
  };
  const taskInto: SavedInto | undefined =
    unnamed === null
      ? database && { as: "task", ...database }
      : { as: "task", id: unnamed, title: null, hasDueDate: hadDay === unnamed };
  const rowInto: SavedInto | undefined =
    unnamedRow === null
      ? row && today
        ? { as: "row", id: row.id, title: row.title, values: rowValues(row, today) }
        : undefined
      : { as: "row", id: unnamedRow, title: null, values: Object.values(values) };
  const goesTo = is === "task" ? taskInto : is === "row" ? rowInto : undefined;
  // What a note waits for; a Task or a row doesn't.
  const unsettled =
    is === "note" &&
    outcome?.kind === "asks" &&
    (outcome.asks === "project" || outcome.asks === "daily-notes")
      ? outcome.asks
      : null;
  const canSave = isWritten && !isAdding && !saving && (is === "note" || goesTo !== undefined);
  const notKept = useSending(
    useShallow((state) => files.flatMap(({ id }) => state.notKept[id] ?? [])),
  );
  const spinner = useAfter(saving, spinnerAfterMs);
  const asked = { database: outcome?.kind === "asks" ? quoted(outcome.database) : "" };

  const save = () => {
    const isWrong =
      is === "row" &&
      today &&
      row?.asks.some((each) => troubleIn(each, standsIn(values, each, today), today) !== null);
    if (isWrong) {
      flushSync(() => setChecked(values));
      form.current!.querySelector<HTMLElement>("input[aria-invalid]")?.focus();
      return;
    }
    void saveQuickNote(server, write, goesTo ?? null);
  };

  const focusField = () => {
    const { value } = field.current!;
    field.current!.focus();
    field.current!.setSelectionRange(value.length, value.length);
  };
  useEffect(() => {
    if (autoFocus) focusField();
  }, [autoFocus]);
  // The next one can follow at once. On a touch screen that would bring the keyboard back.
  useEffect(() => {
    const isDone = outcome?.kind === "saved" || outcome?.kind === "waits";
    if (isDone && !touchSized()) field.current?.focus();
  }, [outcome]);

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", fills && "h-full")}>
      <form
        ref={form}
        className={cn(fills && "flex min-h-40 flex-1 flex-col")}
        aria-label={t("quickNote.title")}
        aria-busy={saving}
        {...{ [ownDropAttribute]: true }}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) save();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          if (canSave) save();
        }}
        {...drop.handlers}
      >
        <MessageBox
          className={cn(fills && "min-h-0 flex-1")}
          data-dropping={drop.dropping || undefined}
          // A phone may not bring its keyboard by itself: a tap anywhere here does.
          onClick={(event: MouseEvent<HTMLElement>) => {
            const on = event.target as HTMLElement;
            if (event.currentTarget.contains(on) && !on.closest("button, textarea, input, li")) {
              // Where it has the focus without the keyboard, only a new focus brings that.
              if (touchSized()) field.current!.blur();
              focusField();
            }
          }}
        >
          <ChipList
            composerKey={quickNoteKey}
            chips={chips ?? []}
            label={t("quickNote.attached")}
            className="px-3 pt-3"
          />
          <Textarea
            ref={field}
            variant="message"
            className={cn(fills && "max-h-none flex-1")}
            rows={3}
            aria-label={t(`quickNote.kinds.${is}`)}
            placeholder={t(is === "note" ? "quickNote.write" : "quickNote.firstLine")}
            readOnly={saving}
            value={text}
            onChange={({ target }) => {
              useComposerStore.getState().setWords(quickNoteKey, target.value);
              if (outcome?.kind === "saved") useQuickNote.setState({ outcome: null });
            }}
            onPaste={(event: ClipboardEvent) => {
              const pasted = filesIn(event.clipboardData);
              if (pasted.length === 0 || saving) return;
              event.preventDefault();
              addFiles(pasted);
            }}
          />
          {is === "row" && row && (
            <>
              <MessageBoxBar>
                <PlacePicker
                  databases={rows}
                  now={row.id}
                  disabled={saving}
                  onPick={(id) => useQuickNote.setState({ rowDatabaseId: id })}
                />
              </MessageBoxBar>
              {today && row.asks.length > 0 && (
                <RowFields
                  key={row.id}
                  asks={row.asks}
                  today={today}
                  disabled={saving}
                  areChecked={checked === values}
                  className="px-4 pt-0.5 pb-2.5"
                  valueOf={(property) => standsIn(values, property, today)}
                  keep={(value) =>
                    useQuickNote.setState((now) => ({
                      values: { ...now.values, [value.property]: value },
                      ...(now.outcome?.kind === "saved" ? { outcome: null } : {}),
                    }))
                  }
                />
              )}
            </>
          )}
          {/* Save takes a second line where the kinds leave it no room: German words are longer. */}
          <MessageBoxBar className="flex-wrap">
            <AttachFiles composerKey={quickNoteKey} opensFiles={false} />
            {(is !== "note" || canBe.task || canBe.row) && (
              <div role="group" aria-label={t("quickNote.saveAs")} className="flex gap-0.5">
                {kinds.map((kind) =>
                  canBe[kind] || is === kind ? (
                    <Button
                      key={kind}
                      type="button"
                      variant="choice"
                      size="kind"
                      aria-pressed={is === kind}
                      disabled={saving}
                      onClick={() => useQuickNote.setState({ as: kind })}
                    >
                      {t(`quickNote.kinds.${kind}`)}
                    </Button>
                  ) : null,
                )}
              </div>
            )}
            <Button
              type="submit"
              size="sm"
              // The main action is the answer, which saves it.
              variant={unsettled ? "outline" : "default"}
              className="ml-auto"
              disabled={!canSave}
              aria-keyshortcuts={ariaShortcut("Mod+Enter", platform)}
            >
              <span className="grid place-items-center">
                <span className={cn("col-start-1 row-start-1", spinner && "opacity-0")}>
                  {t("common.save")}
                </span>
                {spinner && (
                  <LoaderCircle aria-hidden className="col-start-1 row-start-1 animate-spin" />
                )}
              </span>
              <Kbd aria-hidden className="touch:hidden">
                {formatChord("Mod+Enter", platform)}
              </Kbd>
            </Button>
          </MessageBoxBar>
          {goesTo?.as === "task" && (database || goesTo.hasDueDate) && (
            <MessageBoxBar>
              {database && (
                <PlacePicker
                  databases={databases}
                  now={database.id}
                  disabled={saving}
                  onPick={(id) => useQuickNote.setState({ databaseId: id })}
                />
              )}
              {goesTo.hasDueDate && today && (
                <DayButton
                  property={{ ...dueDate, name: t("quickNote.dueDate") }}
                  value={due}
                  today={today}
                  disabled={saving}
                  keep={(value) => useQuickNote.setState({ due: value })}
                />
              )}
            </MessageBoxBar>
          )}
        </MessageBox>
      </form>
      {isWritten && as !== "note" && places?.areUnknown && (
        <p role="status" className="px-1 text-row text-muted-foreground">
          {is === "note"
            ? t(as === "task" ? "quickNote.taskUnknown" : "quickNote.rowUnknown")
            : t(is === "task" ? "quickNote.staysTask" : "quickNote.staysRow")}
        </p>
      )}
      {notKept.length > 0 && !saving && (
        <Trouble>
          {t("quickNote.noRoom", { count: notKept.length, files: notKept.join(", ") })}
        </Trouble>
      )}
      {outcome?.kind === "saved" && !isWritten && (
        <Saved outcome={outcome} today={today} onOpen={onOpen} />
      )}
      {outcome?.kind === "failed" && (
        <Trouble>{t("quickNote.notSaved", { why: asSentence(outcome.why) })}</Trouble>
      )}
      {outcome?.kind === "asks" && outcome.asks === "database" && (
        <Trouble>
          {as === "row"
            ? t(is === "row" ? "quickNote.gonePick" : "quickNote.goneOnlyNote", asked)
            : t(is === "task" ? "quickNote.noTasksPick" : "quickNote.noTasksOnlyNote", asked)}
        </Trouble>
      )}
      {outcome?.kind === "asks" && outcome.asks === "due-date" && (
        <Trouble>{t("quickNote.noDueDate", asked)}</Trouble>
      )}
      {outcome?.kind === "asks" && outcome.asks === "values" && (
        <Trouble>
          {t("quickNote.misfits", {
            ...asked,
            values: (outcome.misfits ?? []).map(misfitInWords).join(", "),
          })}
        </Trouble>
      )}
      {unsettled && <FirstSettle asks={unsettled} onSettled={save} heading={heading} />}
    </div>
  );
}

export const placeName = ({ projectName, title }: Pick<TaskDatabase, "projectName" | "title">) =>
  `${projectName} › ${title}`;

const kinds: readonly QuickKind[] = ["note", "task", "row"];

function PlacePicker({
  databases,
  ...picker
}: {
  databases: readonly (Pick<TaskDatabase, "projectName" | "title"> & { id: string })[];
  now: string;
  disabled: boolean;
  onPick: (id: string) => void;
}) {
  const choices = databases.map((each) => ({ id: each.id, name: placeName(each) }));
  return <Picker label={t("things.database")} choices={choices} {...picker} />;
}

/** A Database in a sentence that starts with it; null where this device can't name it. */
export const quoted = (database: string | null) =>
  database === null ? t("quickNote.itsDatabase") : t("common.quoted", { title: database });

const dueDate = newProperty({ name: "", type: "date" }, 0, () => "due");

/** What was saved, with the way to it. */
export function Saved({
  outcome: { page, day, database },
  today,
  onOpen,
}: {
  outcome: Omit<Extract<Outcome, { kind: "saved" }>, "kind">;
  today: Day | undefined;
  onOpen: ((page: Page) => void) | undefined;
}) {
  return (
    <div role="status" className="flex min-w-0 items-center gap-1 px-1 text-row">
      <span className="min-w-0 truncate text-muted-foreground">
        {savedInWords(day, database, today)}
      </span>
      {page && onOpen && (
        <Button type="button" variant="link" className="-ml-1.5" onClick={() => onOpen(page)}>
          {t("common.open")}
        </Button>
      )}
    </div>
  );
}

function savedInWords(day: Day | null, database: string | null, today: Day | undefined): string {
  if (day === null) {
    return database === null ? t("quickNote.savedToIts") : t("quickNote.savedTo", { database });
  }
  if (day === today) return t("quickNote.savedToday");
  if (today && day === addDays(today, -1)) return t("quickNote.savedYesterday");
  return t("quickNote.savedToDay", { day: longDay(day) });
}

function Trouble({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="px-1 text-row wrap-anywhere text-destructive">
      {children}
    </p>
  );
}
