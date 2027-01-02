// A tool call in the chat: one quiet line that says what Claude does, such as
// "Editing thread.css +1 −1" or "Ran pnpm test". What is behind it, a diff, the
// command and its output, a plan, folds open under it. Every line is as wide as the
// column, with its arrow at the end.

import { slot } from "../filled.tsx";
import { loomToolOf } from "@loom/contract";
import { t } from "@loom/language";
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
import { FoldArrow, Unfolds } from "./fold-row.tsx";
import { useFold, type Fold } from "./folds.ts";
import { LoomToolLine, LoomToolSaid } from "./loom-tool-line.tsx";
import type { ToolRow } from "./steps.ts";

/** What a tool does: its words are `chats.tool` in packages/language, for each step. */
export interface ToolWords {
  icon: LucideIcon;
  does: Does;
}
type Does =
  | "editing"
  | "running"
  | "searching"
  | "findingPhotos"
  | "helping"
  | "reading"
  | "opening"
  | "asking"
  | "planning"
  | "searchingPages"
  | "listing"
  | "looking"
  | "making"
  | "moving"
  | "deleting"
  | "restoring"
  | "undoing"
  | "listingOthers"
  | "settingUp"
  | "importing"
  | "takingOver"
  | "trying";
/** Before it may, while it runs, once it is done, when it failed, and when it was cut off. */
type Step = "asking" | "running" | "done" | "failed" | "cutOff";

const editing: ToolWords = { icon: FilePen, does: "editing" };
const shell: ToolWords = { icon: Terminal, does: "running" };
const searching: ToolWords = { icon: Search, does: "searching" };
const helping: ToolWords = { icon: Bot, does: "helping" };

/** The tools with words of their own; any other goes by its name. */
const words: Record<string, ToolWords> = {
  Bash: shell,
  PowerShell: shell,
  Read: { icon: FileText, does: "reading" },
  Grep: searching,
  Glob: searching,
  WebSearch: searching,
  WebFetch: { icon: Globe, does: "opening" },
  Agent: helping,
  Task: helping,
  AskUserQuestion: { icon: MessageCircleQuestion, does: "asking" },
  ExitPlanMode: { icon: ListChecks, does: "planning" },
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
function stepOf({ result, asks, cutOff }: ToolRow): Step {
  if (result) return result.isError ? "failed" : "done";
  // An answer still open is asked for, whatever became of the turn.
  if (asks) return "asking";
  return cutOff ? "cutOff" : "running";
}

/**
 * A text with its `slot` filled, as pieces of a line: what stands for it may be cut short
 * where the line is, the words around it never.
 */
export function Sentence({ text: whole, children }: { text: string; children: ReactNode }) {
  const [before = "", after = ""] = whole.split(slot).map((piece) => piece.trim());
  return (
    <>
      {before && <span className="shrink-0">{before}</span>}
      {children}
      {after && <span className="shrink-0">{after}</span>}
    </>
  );
}

/** "Edited thread.css": what the tool does, and what it acts on. */
export const Said = ({
  row,
  does,
  children,
}: {
  row: ToolRow;
  does: Does;
  children: ReactNode;
}) => <Sentence text={t(`chats.tool.${does}.${stepOf(row)}`, { what: slot })}>{children}</Sentence>;

export interface ToolLineProps {
  row: ToolRow;
  /** The newest step of a turn that runs: Claude is at work on it, or on what comes next. */
  live?: boolean | undefined;
}

export function ToolLine({ row, live }: ToolLineProps) {
  const loomTool = loomToolOf(row.name);
  return loomTool ? (
    <LoomToolLine row={row} live={live} tool={loomTool} />
  ) : (
    <AgentToolLine row={row} live={live} />
  );
}

/** What a call's line says, without what is behind it. */
export function ToolSaid({ row, live }: ToolLineProps) {
  const loomTool = loomToolOf(row.name);
  return loomTool ? (
    <LoomToolSaid row={row} live={live} tool={loomTool} />
  ) : (
    <AgentToolSaid row={row} live={live} />
  );
}

function AgentToolSaid({ row, live }: ToolLineProps) {
  const file = fileOf(row);
  const edits = row.edits?.length ? row.edits : null;
  const own = edits ? editing : words[row.name];
  const subject = file ? null : subjectOf(row);
  const about = (
    <>
      {file && <span className="truncate text-foreground">{fileName(file)}</span>}
      {subject && (
        <span className="min-w-0 truncate font-mono text-code text-foreground">{subject}</span>
      )}
    </>
  );
  return (
    <>
      <StateIcon row={row} icon={own?.icon ?? Wrench} said={own !== undefined} live={live} />
      {own ? (
        <Said row={row} does={own.does}>
          {about}
        </Said>
      ) : (
        <>
          <span className="shrink-0">{row.name}</span>
          {about}
        </>
      )}
      {edits && <LineCounts edits={edits} />}
    </>
  );
}

/** A tool the agent has of its own, or of an MCP server's. */
function AgentToolLine({ row, live }: ToolLineProps) {
  const file = fileOf(row);
  const edits = row.edits?.length ? row.edits : null;
  const subject = file ? null : subjectOf(row);
  const command = text(row.input.command);
  const plan = text(row.input.plan);
  const output = row.result && (row.result.isError || !edits) ? row.result.output : "";
  const folds = Boolean(edits || file || command || plan || output);
  return (
    <LineFrame
      row={row}
      fold={useFold(row.id)}
      line={<AgentToolSaid row={row} live={live} />}
      title={file ?? subject ?? undefined}
      folds={folds}
    >
      {edits && <EditDiff edits={edits} className="w-full" />}
      {plan && (
        <div className="w-full rounded-xl border px-4 py-3">
          <Markdown text={plan} />
        </div>
      )}
      {command && <Output label={t("chats.call.command")} text={command} />}
      {output && (
        <Output
          label={t(row.result?.isError ? "chats.call.error" : "chats.call.output")}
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
  row = {},
  fold: { open, fresh, toggle },
  line,
  title,
  folds,
  children,
}: {
  /** The call it is about, if it is about one. */
  row?: Partial<Pick<ToolRow, "name" | "parentId">>;
  fold: Fold;
  line: ReactNode;
  title?: string | undefined;
  folds: boolean;
  children?: ReactNode;
}) {
  const lineId = useId();
  const classes = "flex min-h-7 items-center gap-2 self-stretch text-row text-muted-foreground";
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
            className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-2 [&_a]:pointer-events-auto"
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
      {folds && (
        <Unfolds open={open} fresh={fresh}>
          {children}
        </Unfolds>
      )}
    </div>
  );
}

/** Claude is between two steps. */
export const WorkingIcon = () => (
  <LoaderCircle aria-label={t("chats.claudeWorks")} className="size-4 shrink-0 animate-spin" />
);

export function StateIcon({
  row,
  icon: Icon,
  said,
  live = false,
}: {
  row: ToolRow;
  icon: LucideIcon;
  /** The line's own words already say that it runs, or that it failed. */
  said: boolean;
  /** Claude works on, though this step may be done. */
  live?: boolean | undefined;
}) {
  if (live && row.result) return <WorkingIcon />;
  const named = (label: string) => (said ? { "aria-hidden": true } : { "aria-label": label });
  if (row.result?.isError) {
    return (
      <CircleX {...named(t("chats.call.failed"))} className="size-4 shrink-0 text-destructive" />
    );
  }
  if (row.asks && !row.result) {
    return <Hand aria-label={t("chats.call.waits")} className="size-4 shrink-0" />;
  }
  if (row.cutOff && !row.result) {
    return <CircleSlash aria-label={t("chats.call.cutOff")} className="size-4 shrink-0" />;
  }
  if (!row.result) {
    return (
      <LoaderCircle {...named(t("chats.call.running"))} className="size-4 shrink-0 animate-spin" />
    );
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
