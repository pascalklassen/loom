// Search in Code, in Code's right sidebar (Ctrl Shift F): the lines of the
// checkout's files that hold what the person types, as it is written. Two
// switches: match capitals, whole words. Results are grouped by file, and a file
// folds. A click opens the file at the line in a preview tab, a double-click
// keeps the tab. Typing on ends the search that runs: Query cancels a read
// nobody shows any more.

import { type CheckoutRef, type FoundInCode, type FoundLine } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@loom/ui/components/input-group";
import { cn } from "@loom/ui/lib/class-names";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronRight, LoaderCircle, Search } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { showLine } from "../code/line-to-show.ts";
import { useCheckoutReadable } from "../git/git-query.ts";
import { orpc } from "../rpc/client.ts";
import { Note } from "../shell/note.tsx";
import { spinnerAfterMs, stageWordsAfterMs, useAfter } from "../use-after.ts";
import { useSettled } from "../use-settled.ts";
import { fileTabOf } from "../workbench/panel-kinds.ts";
import { useWorkbenchPlace } from "../workbench/place.ts";
import { useTabOpener } from "../workbench/tab-opener.ts";
import { useCodeSearch, useCodeSearches } from "./code-search-store.ts";
import { checkoutKey, checkoutOf, fileModelPath } from "./files-query.ts";
import { FolderPath } from "./folder-path.tsx";
import { useMarkdownView } from "./markdown-tab.tsx";

export function CodeSearchPanel() {
  const place = useWorkbenchPlace();
  const checkout = checkoutOf(place);
  const readable = useCheckoutReadable(place.workspaceId) || !place.workspaceId;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {!checkout ? (
        <Note>Choose a Workspace or a Project to search its files.</Note>
      ) : !readable ? (
        <Note>The files can be searched once the Workspace's Worktree is ready.</Note>
      ) : (
        <CheckoutSearch key={checkoutKey(checkout)} checkout={checkout} />
      )}
    </div>
  );
}

function CheckoutSearch({ checkout }: { checkout: CheckoutRef }) {
  const key = checkoutKey(checkout);
  const { text, matchCapitals, wholeWords } = useCodeSearch(key);
  const change = useCodeSearches((state) => state.change);
  const settled = useSettled(text, text === "" ? 0 : 200);
  const search = useQuery({
    ...orpc.files.search.queryOptions({
      input: { checkout, text: settled, matchCapitals, wholeWords },
    }),
    enabled: settled !== "",
    // The lines stay while the next search runs, so the list doesn't flicker;
    // an emptied field starts again from none.
    placeholderData: keepPreviousData,
    initialData: settled === "" ? noLines : undefined,
  });
  const waiting = text !== "" && (search.isFetching || settled !== text);
  const spinner = useAfter(waiting, spinnerAfterMs);
  const words = useAfter(waiting, stageWordsAfterMs);
  // What answers the text, not one before it.
  const answer = settled === text && !search.isPlaceholderData ? search.data : undefined;
  const failed = search.isError && !waiting;
  const listed = text !== "" && !failed && search.data?.files.length ? search.data : undefined;
  const field = useRef<HTMLInputElement>(null);
  const asked = useCodeSearches((state) => state.fieldAsked);
  useEffect(() => {
    if (!asked) return;
    field.current?.focus();
    field.current?.select();
    useCodeSearches.setState({ fieldAsked: false });
  }, [asked]);

  return (
    <>
      <div className="flex shrink-0 flex-col gap-1 px-2 pt-1 pb-2">
        <InputGroup>
          <InputGroupAddon>
            {spinner ? <LoaderCircle className="animate-spin" /> : <Search />}
          </InputGroupAddon>
          <InputGroupInput
            ref={field}
            aria-label="Search in Code"
            placeholder="Search in the files"
            value={text}
            maxLength={1000}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            onChange={(event) => change(key, { text: event.target.value, folded: [] })}
          />
        </InputGroup>
        <div className="flex flex-wrap gap-0.5">
          <Button
            variant="choice"
            size="xs"
            aria-pressed={matchCapitals}
            onClick={() => change(key, { matchCapitals: !matchCapitals })}
          >
            Match capitals
          </Button>
          <Button
            variant="choice"
            size="xs"
            aria-pressed={wholeWords}
            onClick={() => change(key, { wholeWords: !wholeWords })}
          >
            Whole words
          </Button>
        </div>
      </div>
      <p
        role="status"
        aria-busy={(!answer && !failed) || undefined}
        className="mb-2 grid min-h-lh shrink-0 px-4 text-2xs text-muted-foreground"
      >
        {text === "" ? (
          "Finds text in every file, new ones too, but not in those git ignores."
        ) : failed ? (
          `The files couldn't be searched. ${search.error.message}`
        ) : answer ? (
          summary(answer)
        ) : (
          <>
            {/* No longer true, so not shown; its room stays, so the list below doesn't move. */}
            {listed && <span className="invisible col-start-1 row-start-1">{summary(listed)}</span>}
            {words && <span className="col-start-1 row-start-1">Searching…</span>}
          </>
        )}
      </p>
      {listed && (
        <ul aria-label="Results" className="relative min-h-0 flex-1 overflow-auto pb-2">
          {listed.files.map((file) => (
            <FoundFile key={file.path} checkout={checkout} {...file} />
          ))}
        </ul>
      )}
    </>
  );
}

const noLines: FoundInCode = { files: [], stopped: false };

function summary({ files, stopped }: FoundInCode): string {
  const lines = files.reduce((sum, file) => sum + file.lines.length, 0);
  if (stopped) return `Stopped after ${counted(lines, "line")}. Type more to find fewer.`;
  if (lines === 0) return "Nothing found.";
  return `${counted(lines, "line")} in ${counted(files.length, "file")}`;
}

const row =
  "flex h-row w-full items-center rounded-lg text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

function FoundFile({
  checkout,
  path,
  lines,
}: {
  checkout: CheckoutRef;
  path: string;
  lines: readonly FoundLine[];
}) {
  const key = checkoutKey(checkout);
  const { folded } = useCodeSearch(key);
  const change = useCodeSearches((state) => state.change);
  const openTab = useTabOpener();
  const listId = useId();
  const open = !folded.includes(path);
  const slash = path.lastIndexOf("/");

  const openAt = (line: number, preview: boolean) => {
    const model = fileModelPath(checkout, path);
    const kept = preview ? { preview } : {};
    // A line is one of the source's: Markdown shows that, and an SVG is text here.
    if (fileTabOf(path).kind === "markdown") {
      useMarkdownView.getState().setSource(model, true);
      openTab({ kind: "markdown", path, view: "source", ...kept });
    } else {
      openTab({ kind: "file", path, ...kept });
    }
    showLine(model, line);
  };

  return (
    <li className="px-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={cn(row, "gap-1.5 px-1.5 text-row")}
        onClick={() =>
          change(key, { folded: open ? [...folded, path] : folded.filter((each) => each !== path) })
        }
      >
        <ChevronRight
          aria-hidden
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
        <span className="truncate">{path.slice(slash + 1)}</span>
        {slash !== -1 && (
          <FolderPath path={path.slice(0, slash)} className="min-w-0 flex-1 text-2xs" />
        )}
        <span className="ml-auto shrink-0 text-2xs text-muted-foreground tabular-nums">
          {lines.length}
        </span>
      </button>
      {open && (
        <ul id={listId}>
          {lines.map((line) => (
            <li key={line.line}>
              <button
                type="button"
                className={cn(row, "gap-2 px-2")}
                onClick={() => openAt(line.line, true)}
                onDoubleClick={() => openAt(line.line, false)}
              >
                <span className="min-w-6 shrink-0 text-right text-2xs text-muted-foreground tabular-nums">
                  <span className="sr-only">Line </span>
                  {line.line}
                </span>
                <span className="truncate font-mono text-xs whitespace-pre">{marked(line)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The line's text with its matches marked. */
function marked({ text, matches }: FoundLine): ReactNode[] {
  let at = 0;
  const parts = matches.flatMap(({ start, end }) => {
    const before = text.slice(at, start);
    at = end;
    return [
      before,
      <mark key={start} className="rounded-sm bg-chosen text-strong">
        {text.slice(start, end)}
      </mark>,
    ];
  });
  return [...parts, text.slice(at)];
}

function counted(count: number, what: string): string {
  return `${count.toLocaleString("en")} ${what}${count === 1 ? "" : "s"}`;
}
