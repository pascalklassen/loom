// The Quick note box: words, links, photos and files that become a line in the day's
// note, or a Task. It has nothing of what it stands in, so that it can stand elsewhere
// than in the shell's dialog (quick-note-dialog.tsx), and is told what to do it with.

import { dayInWords, longDay, addDays, newProperty } from "@loom/databases";
import type { Day, Page, TaskDatabase } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Kbd } from "@loom/ui/components/kbd";
import { MessageBox, MessageBoxBar } from "@loom/ui/components/message-box";
import { Textarea } from "@loom/ui/components/textarea";
import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { ChevronDown, LoaderCircle } from "lucide-react";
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
import { quickNoteKey, useComposerStore } from "../chats/composer-store.ts";
import { attachmentsOf } from "../chats/context-chips.ts";
import { useContextDrop } from "../chats/context-drop.ts";
import { AttachFiles, ChipList } from "../chats/message-chips.tsx";
import { filesIn, useAddFiles } from "../chats/message-files.ts";
import { Picker } from "../databases/picker.tsx";
import { DayPanel } from "../databases/values/date-value.tsx";
import { ariaShortcut, formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { asSentence } from "../words.ts";
import { ownDropAttribute } from "../workbench/drops.ts";
import { hasSomething, useQuickNote, type Outcome, type TaskPlaces } from "./quick-note-store.ts";
import { saveQuickNote, type WriteQuickNote } from "./save-quick-note.ts";
import { FirstSettle } from "./first-settle.tsx";

export interface QuickNoteBoxProps {
  /** The Databases a Task can go to; undefined until they are known. */
  places: TaskPlaces | undefined;
  /** By the computer's clock, or that of a phone it can't be asked from; undefined until it is known. */
  today: Day | undefined;
  write: WriteQuickNote;
  /** Shows the note or the Task that was written. Without it, there is no way there. */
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
  const { isTask: wantsTask, databaseId, due, saving, outcome } = useQuickNote();
  const server = use(AttachmentServerContext);
  const field = useRef<HTMLTextAreaElement>(null);
  const addFiles = useAddFiles(quickNoteKey, false);
  const drop = useContextDrop(quickNoteKey, false);
  const platform = detectPlatform();

  const files = attachmentsOf(chips ?? []);
  const isWritten = hasSomething({ text, files });
  const databases = places?.databases ?? [];
  // One that was written as a Task stays one until it is known where that can go.
  const isTask = wantsTask && (places === undefined || databases.length > 0);
  const at = (id: string | null) => databases.find((each) => each.id === id);
  const database = at(databaseId) ?? at(places?.last ?? null) ?? databases[0];
  // What a note waits for; a Task doesn't.
  const unsettled =
    !isTask &&
    outcome?.kind === "asks" &&
    (outcome.asks === "project" || outcome.asks === "daily-notes")
      ? outcome.asks
      : null;
  const canSave = isWritten && !isAdding && !saving && (!isTask || database !== undefined);
  const notKept = useSending(
    useShallow((state) => files.flatMap(({ id }) => state.notKept[id] ?? [])),
  );
  const spinner = useAfter(saving, spinnerAfterMs);

  const save = () => void saveQuickNote(server, write, isTask && database ? database : null);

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
        className={cn(fills && "flex min-h-40 flex-1 flex-col")}
        aria-label="Quick note"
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
            label="Files"
            className="px-3 pt-3"
          />
          <Textarea
            ref={field}
            variant="message"
            className={cn(fills && "max-h-none flex-1")}
            rows={3}
            aria-label={isTask ? "Task" : "Note"}
            placeholder={isTask ? "The first line is its title" : "Write something down"}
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
          <MessageBoxBar>
            <AttachFiles composerKey={quickNoteKey} opensFiles={false} />
            {(isTask || databases.length > 0) && (
              <div role="group" aria-label="Save it as" className="flex gap-0.5">
                {[false, true].map((asTask) => (
                  <Button
                    key={String(asTask)}
                    type="button"
                    variant="choice"
                    size="sm"
                    aria-pressed={isTask === asTask}
                    disabled={saving}
                    onClick={() => useQuickNote.setState({ isTask: asTask })}
                  >
                    {asTask ? "Task" : "Note"}
                  </Button>
                ))}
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
                <span className={cn("col-start-1 row-start-1", spinner && "opacity-0")}>Save</span>
                {spinner && (
                  <LoaderCircle aria-hidden className="col-start-1 row-start-1 animate-spin" />
                )}
              </span>
              <Kbd aria-hidden className="touch:hidden">
                {formatChord("Mod+Enter", platform)}
              </Kbd>
            </Button>
          </MessageBoxBar>
          {isTask && database && (
            <MessageBoxBar>
              <Picker
                label="Database"
                now={database.id}
                disabled={saving}
                choices={databases.map((each) => ({ id: each.id, name: placeName(each) }))}
                onPick={(id) => useQuickNote.setState({ databaseId: id })}
              />
              {database.hasDueDate && today && (
                <DueDate due={due} today={today} disabled={saving} />
              )}
            </MessageBoxBar>
          )}
        </MessageBox>
      </form>
      {notKept.length > 0 && !saving && (
        <Trouble>
          {`This device has no room to keep ${notKept.join(", ")}. Leave Quick note open until Loom has ${notKept.length === 1 ? "it" : "them"}.`}
        </Trouble>
      )}
      {outcome?.kind === "saved" && !isWritten && (
        <Saved outcome={outcome} today={today} onOpen={onOpen} />
      )}
      {outcome?.kind === "failed" && <Trouble>Couldn't save it: {asSentence(outcome.why)}</Trouble>}
      {outcome?.kind === "asks" && outcome.asks === "database" && (
        <Trouble>
          {`“${outcome.database}” takes no Tasks any more. ${isTask ? "Pick where it goes, and save it again." : "Without another Database for Tasks it can only be a note."}`}
        </Trouble>
      )}
      {outcome?.kind === "asks" && outcome.asks === "due-date" && (
        <Trouble>
          {`“${outcome.database}” has no due date any more. Save it again to leave the date out.`}
        </Trouble>
      )}
      {unsettled && <FirstSettle asks={unsettled} onSettled={save} heading={heading} />}
    </div>
  );
}

export const placeName = ({ projectName, title }: Pick<TaskDatabase, "projectName" | "title">) =>
  `${projectName} › ${title}`;

const dueDate = newProperty({ name: "Due date", type: "date" }, 0, () => "due");

function DueDate({ due, today, disabled }: { due: Day | null; today: Day; disabled: boolean }) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  const says = due === null ? "No date" : dayInWords(due, today);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-label={`Due date: ${says}`}
        aria-haspopup="dialog"
        aria-expanded={at !== null}
        onClick={(event) => setAt(event.currentTarget)}
      >
        {says}
        <ChevronDown />
      </Button>
      {at && (
        <DayPanel
          property={dueDate}
          value={due}
          today={today}
          label="Due date"
          at={at}
          keep={(value) => useQuickNote.setState({ due: value as Day | null })}
          close={() => flushSync(() => setAt(null))}
        />
      )}
    </>
  );
}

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
        Saved to {day === null ? database : dayWords(day, today)}
      </span>
      {page && onOpen && (
        <Button type="button" variant="link" className="-ml-1.5" onClick={() => onOpen(page)}>
          Open
        </Button>
      )}
    </div>
  );
}

function dayWords(day: Day, today: Day | undefined): string {
  if (day === today) return "today";
  return today && day === addDays(today, -1) ? "yesterday" : longDay(day);
}

function Trouble({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="px-1 text-row wrap-anywhere text-destructive">
      {children}
    </p>
  );
}
