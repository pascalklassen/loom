// A tool call in the chat: one quiet line that says what Claude does, such as
// "Editing thread.css +1 −1" or "Ran pnpm test". What is behind it, a diff, the
// command and its output, a plan, folds open under it.

import { loomToolOf } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import {
  Bot,
  CircleSlash,
  CircleX,
  FilePen,
  FileText,
  Globe,
  Hand,
  ListChecks,
  LoaderCircle,
  type LucideIcon,
  MessageCircleQuestion,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import { useId, type ReactNode } from "react";
import { Markdown } from "../code/markdown.tsx";
import { notText } from "../find/drawn-text.ts";
import { OpenFile } from "./changed-files.tsx";
import { fileName } from "./checkout-path.ts";
import { EditDiff, LineCounts } from "./edit-diff.tsx";
import { FoldArrow, Unfolded } from "./fold-row.tsx";
import { useFold } from "./folds.ts";
import { LoomToolLine } from "./loom-tool-line.tsx";
import type { TranscriptRow } from "./transcript.ts";

export type ToolRow = Extract<TranscriptRow, { kind: "tool" }>;

/** What a tool does, in words: before it may, while it runs, once it is done, when it failed, and when it was cut off. */
export interface ToolWords {
  icon: LucideIcon;
  asking: string;
  running: string;
  done: string;
  failed: string;
  cutOff: string;
}

const editing: ToolWords = {
  icon: FilePen,
  asking: "Wants to edit",
  running: "Editing",
  done: "Edited",
  failed: "Couldn't edit",
  cutOff: "Was editing",
};
const shell: ToolWords = {
  icon: Terminal,
  asking: "Wants to run",
  running: "Running",
  done: "Ran",
  failed: "Failed:",
  cutOff: "Was running",
};
const searching: ToolWords = {
  icon: Search,
  asking: "Wants to search for",
  running: "Searching for",
  done: "Searched for",
  failed: "Couldn't search for",
  cutOff: "Was searching for",
};
const helping: ToolWords = {
  icon: Bot,
  asking: "Wants to ask another agent:",
  running: "Asking another agent:",
  done: "Asked another agent:",
  failed: "Another agent failed:",
  cutOff: "Was asking another agent:",
};

/** The tools with words of their own; any other goes by its name. */
const words: Record<string, ToolWords> = {
  Bash: shell,
  PowerShell: shell,
  Read: {
    icon: FileText,
    asking: "Wants to read",
    running: "Reading",
    done: "Read",
    failed: "Couldn't read",
    cutOff: "Was reading",
  },
  Grep: searching,
  Glob: searching,
  WebSearch: searching,
  WebFetch: {
    icon: Globe,
    asking: "Wants to open",
    running: "Opening",
    done: "Opened",
    failed: "Couldn't open",
    cutOff: "Was opening",
  },
  Agent: helping,
  Task: helping,
  AskUserQuestion: {
    icon: MessageCircleQuestion,
    asking: "Asking you",
    running: "Asking you",
    done: "Asked you",
    failed: "Asked you, without an answer",
    cutOff: "Was asking you",
  },
  ExitPlanMode: {
    icon: ListChecks,
    asking: "Showing you its plan",
    running: "Showing you its plan",
    done: "Made a plan",
    failed: "Made a plan that wasn't taken",
    cutOff: "Was showing you its plan",
  },
};

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** The file a tool call reads or writes, as it names it. */
function fileOf({ input, edits }: ToolRow): string | null {
  return text(input.file_path) ?? text(input.notebook_path) ?? edits?.[0]?.path ?? null;
}

/** What a tool call acts on, when it isn't a file. */
function subjectOf({ input }: ToolRow): string | null {
  for (const key of ["command", "path", "pattern", "query", "url", "description"]) {
    const value = text(input[key]);
    if (value) return value;
  }
  return null;
}

/** How far a tool call is, by the words for it. */
export function stepOf({ result, asks, cutOff }: ToolRow): Exclude<keyof ToolWords, "icon"> {
  if (result) return result.isError ? "failed" : "done";
  // An answer still open is asked for, whatever became of the turn.
  if (asks) return "asking";
  return cutOff ? "cutOff" : "running";
}

export function ToolLine({ row }: { row: ToolRow }) {
  const loomTool = loomToolOf(row.name);
  return loomTool ? <LoomToolLine row={row} tool={loomTool} /> : <AgentToolLine row={row} />;
}

/** A tool the agent has of its own, or of an MCP server's. */
function AgentToolLine({ row }: { row: ToolRow }) {
  const file = fileOf(row);
  const edits = row.edits?.length ? row.edits : null;
  const own = edits ? editing : words[row.name];
  const subject = file ? null : subjectOf(row);
  const command = text(row.input.command);
  const plan = text(row.input.plan);
  const output = row.result && (row.result.isError || !edits) ? row.result.output : "";
  const folds = Boolean(edits || file || command || plan || output);

  const verb = own?.[stepOf(row)];
  const line = (
    <>
      <StateIcon row={row} icon={own?.icon ?? Wrench} said={own !== undefined} />
      <span className="shrink-0">{verb ?? row.name}</span>
      {file && <span className="truncate text-foreground">{fileName(file)}</span>}
      {subject && (
        <span className="min-w-0 truncate font-mono text-code text-foreground">{subject}</span>
      )}
      {edits && <LineCounts edits={edits} />}
    </>
  );
  return (
    <LineFrame row={row} line={line} title={file ?? subject ?? undefined} folds={folds}>
      {edits && <EditDiff edits={edits} className="w-full" />}
      {plan && (
        <div className="w-full rounded-xl border px-4 py-3">
          <Markdown text={plan} />
        </div>
      )}
      {command && <Output label="Command" text={command} />}
      {output && (
        <Output
          label={row.result?.isError ? "Error" : "Output"}
          text={output}
          isError={row.result?.isError}
        />
      )}
      {file && <OpenFile path={file} />}
    </LineFrame>
  );
}

/**
 * One quiet line, which folds its children open under itself when there is more to it.
 * The button for that lies behind the words, so that a link in them stays one.
 */
export function LineFrame({
  row,
  line,
  title,
  folds,
  children,
}: {
  row: ToolRow;
  line: ReactNode;
  title?: string | undefined;
  folds: boolean;
  children?: ReactNode;
}) {
  const { open, fresh, toggle } = useFold(row.id);
  const lineId = useId();
  const classes = "flex min-h-7 max-w-full items-center gap-2 text-row text-muted-foreground";
  return (
    <div data-tool={row.name} className={cn("flex flex-col items-start", row.parentId && "pl-6")}>
      {folds ? (
        <div
          {...notText}
          data-folded={!open || undefined}
          // The hover fill stands out over the column, so the icon stays on the text's edge.
          className={cn(classes, "relative -mx-1.5 px-1.5 touch:min-h-11")}
        >
          <button
            type="button"
            aria-expanded={open}
            aria-labelledby={lineId}
            title={title}
            className="absolute inset-0 rounded-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={toggle}
          />
          <span
            id={lineId}
            className="pointer-events-none relative flex min-w-0 items-center gap-2 [&_a]:pointer-events-auto"
          >
            {line}
          </span>
          <span className="pointer-events-none relative">
            <FoldArrow open={open} />
          </span>
        </div>
      ) : (
        <p className={classes}>{line}</p>
      )}
      {folds && open && <Unfolded fresh={fresh}>{children}</Unfolded>}
    </div>
  );
}

export function StateIcon({
  row,
  icon: Icon,
  said,
}: {
  row: ToolRow;
  icon: LucideIcon;
  /** The line's own words already say that it runs, or that it failed. */
  said: boolean;
}) {
  const named = (label: string) => (said ? { "aria-hidden": true } : { "aria-label": label });
  if (row.result?.isError) {
    return <CircleX {...named("Failed")} className="size-4 shrink-0 text-destructive" />;
  }
  if (row.asks && !row.result) {
    return <Hand aria-label="Waits for you" className="size-4 shrink-0" />;
  }
  if (row.cutOff && !row.result) {
    return <CircleSlash aria-label="Cut off" className="size-4 shrink-0" />;
  }
  if (!row.result) {
    return <LoaderCircle {...named("Running")} className="size-4 shrink-0 animate-spin" />;
  }
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

/** What was run or printed, as it is. It scrolls by itself, so the keyboard has to reach it. */
export function Output({
  label,
  text: printed,
  isError,
}: {
  label: string;
  text: string;
  isError?: boolean;
}) {
  return (
    <pre
      {...notText}
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn(
        "max-h-64 w-full overflow-auto rounded-lg bg-sidebar px-3 py-2 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isError && "text-destructive",
      )}
    >
      {printed}
    </pre>
  );
}
