import {
    Bot,
    ChevronRight,
    CircleAlert,
    CircleX,
    FilePen,
    FileText,
    Globe,
    Info,
    ListTodo,
    Search,
    Sparkles,
    SquareTerminal,
    TriangleAlert,
    Wrench,
    type LucideIcon,
} from 'lucide-react';
import { usePage } from '@inertiajs/react';
import { createContext, memo, useContext, useMemo, useState } from 'react';
import { LineCounts } from '@/components/changes/PatchDiff';
import { logIn } from '@/components/Login';
import { Markdown } from '@/components/Markdown';
import { DetailLabel, ToolInput, ToolOutput } from '@/components/session/ToolDetails';
import { WaitingPointCard } from '@/components/session/WaitingPointCard';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { formatCost, formatDuration, plural } from '@/lib/labels';
import { patchCounts } from '@/lib/patch';
import { isSubAgentTool, isTerminalTool, summarizeToolInput, toolDisplayName } from '@/lib/tools';
import {
    countNested,
    type NoticeEntry,
    type ResultEntry,
    type ThinkingEntry,
    type ToolEntry,
    type TranscriptEntry,
    type UserEntry,
} from '@/lib/transcript';
import { cn } from '@/lib/utils';
import type { SharedProps } from '@/types';

/** Whether the Session can still produce results: a tool call without one is running, not abandoned. */
export const SessionActiveContext = createContext(false);

const rowButton =
    'flex h-7 w-full min-w-0 items-center gap-2 rounded-md px-1.5 text-left text-xs outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50';

const toolIcons: Record<string, LucideIcon> = {
    Bash: SquareTerminal,
    PowerShell: SquareTerminal,
    Read: FileText,
    Write: FilePen,
    Edit: FilePen,
    MultiEdit: FilePen,
    NotebookEdit: FilePen,
    Glob: Search,
    Grep: Search,
    ToolSearch: Search,
    WebFetch: Globe,
    WebSearch: Globe,
    Task: Bot,
    Agent: Bot,
    TodoWrite: ListTodo,
    Skill: Sparkles,
};

const longMessageChars = 1_500;
const longMessageLines = 16;

function UserMessage({ entry }: { entry: UserEntry }) {
    const long = entry.text.length > longMessageChars || entry.text.split('\n').length > longMessageLines;
    const [expanded, setExpanded] = useState(false);

    return (
        <div data-entry="user" className="flex flex-col items-end gap-1">
            <div
                className={cn(
                    'max-w-[85%] rounded-2xl bg-muted px-3.5 py-2 text-sm leading-relaxed wrap-break-word whitespace-pre-wrap',
                    long && !expanded && 'max-h-48 overflow-hidden mask-b-from-60%',
                )}
            >
                <span className="sr-only">You: </span>
                {entry.text}
            </div>
            {long && (
                <Button variant="ghost" size="xs" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                    {expanded ? 'Show less' : 'Show all'}
                </Button>
            )}
        </div>
    );
}

function Thinking({ entry }: { entry: ThinkingEntry }) {
    const [open, setOpen] = useState(false);

    return (
        <div data-entry="thinking" className="min-w-0">
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={rowButton}>
                <ChevronRight
                    aria-hidden="true"
                    className={cn('size-3 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
                />
                <span className="text-muted-foreground">Thinking</span>
            </button>
            {open && (
                <p className="mt-1 ml-3 border-l py-1 pl-3 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                    {entry.text}
                </p>
            )}
        </div>
    );
}

function ToolStatusIcon({ entry, active }: { entry: ToolEntry; active: boolean }) {
    if (entry.result === null && active) {
        return <Spinner aria-label="Running" className="size-3.5 shrink-0 text-muted-foreground" />;
    }

    if (entry.result?.isError) {
        return <CircleX role="img" aria-label="Failed" className="size-3.5 shrink-0 text-destructive" />;
    }

    const Icon = toolIcons[entry.name] ?? Wrench;
    return <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />;
}

const ToolCall = memo(function ToolCall({ entry }: { entry: ToolEntry }) {
    const [open, setOpen] = useState(false);
    const active = useContext(SessionActiveContext);
    const summary = summarizeToolInput(entry.name, entry.input);
    const nested = entry.children.length > 0 || isSubAgentTool(entry.name) ? countNested(entry) : 0;
    const patch = entry.result?.patch ?? null;
    const counts = useMemo(() => (patch === null ? null : patchCounts(patch)), [patch]);

    return (
        <div data-entry="tool" className="min-w-0">
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={rowButton}>
                <ChevronRight
                    aria-hidden="true"
                    className={cn('size-3 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
                />
                <ToolStatusIcon entry={entry} active={active} />
                <span className="shrink-0 font-medium">{toolDisplayName(entry.name)}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{summary}</span>
                {counts !== null && <LineCounts added={counts.added} removed={counts.removed} />}
                {nested > 0 && <span className="shrink-0 text-muted-foreground">{plural(nested, 'step')}</span>}
                {entry.result === null && !active && <span className="shrink-0 text-muted-foreground">No result</span>}
            </button>
            {open && (
                <div className="mt-1 mb-2 ml-3 flex min-w-0 flex-col gap-3 border-l py-1 pl-3">
                    <div className="flex min-w-0 flex-col gap-1">
                        <DetailLabel>Input</DetailLabel>
                        <ToolInput name={entry.name} input={entry.input} patch={patch} />
                        {entry.result?.patchTooLarge && (
                            <p className="text-xs text-muted-foreground">This edit is too large to show.</p>
                        )}
                    </div>
                    {entry.children.length > 0 && (
                        <div className="flex min-w-0 flex-col gap-1">
                            <DetailLabel>Sub-agent</DetailLabel>
                            <div className="transcript-flow">
                                {entry.children.map((child) => (
                                    <TranscriptEntryView key={child.key} entry={child} />
                                ))}
                            </div>
                        </div>
                    )}
                    {entry.result !== null && (
                        <ToolOutput
                            content={entry.result.content}
                            isError={entry.result.isError}
                            ansi={isTerminalTool(entry.name)}
                        />
                    )}
                </div>
            )}
        </div>
    );
});

function TurnResult({ entry }: { entry: ResultEntry }) {
    if (entry.isError || entry.errors.length > 0) {
        return (
            <div
                data-entry="result"
                role="alert"
                className="flex gap-2 rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive"
            >
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <div className="flex min-w-0 flex-col gap-1">
                    <p className="font-medium">The turn ended with an error</p>
                    {entry.errors.length > 0 ? (
                        entry.errors.map((error) => (
                            <p key={error} className="wrap-break-word whitespace-pre-wrap">
                                {error}
                            </p>
                        ))
                    ) : (
                        <p className="font-mono text-xs">{entry.subtype}</p>
                    )}
                </div>
            </div>
        );
    }

    const facts = [
        entry.durationMs === null ? null : formatDuration(entry.durationMs),
        entry.costUsd === null ? null : formatCost(entry.costUsd),
    ].filter((fact) => fact !== null);

    return (
        <div
            data-entry="result"
            role="separator"
            aria-label={facts.length > 0 ? `Turn finished: ${facts.join(', ')}` : 'Turn finished'}
            className="flex items-center gap-3 text-[0.6875rem] text-muted-foreground/80"
        >
            <span className="h-px flex-1 bg-border" />
            {facts.length > 0 && <span>{facts.join(' · ')}</span>}
            {facts.length > 0 && <span className="h-px flex-1 bg-border" />}
        </div>
    );
}

const noticeStyles: Record<NoticeEntry['level'], { icon: LucideIcon; tone: string }> = {
    info: { icon: Info, tone: 'text-muted-foreground' },
    warning: { icon: TriangleAlert, tone: 'text-amber-600 dark:text-amber-400' },
    error: { icon: CircleAlert, tone: 'text-destructive' },
};

function Notice({ entry }: { entry: NoticeEntry }) {
    const { icon: Icon, tone } = noticeStyles[entry.level];
    const accounts = usePage<SharedProps>().props.accounts;
    const loggedOut = accounts?.find((account) => account.id === entry.login && account.login.state === 'logged_out');

    return (
        <div data-entry="notice" className={cn('flex items-start gap-2 px-1.5 text-xs', tone)}>
            <Icon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
            <p className="min-w-0 wrap-break-word whitespace-pre-wrap">{entry.text}</p>
            {loggedOut !== undefined && (
                <Button size="xs" className="-my-0.5 shrink-0" onClick={() => logIn(loggedOut.id)}>
                    Log in
                </Button>
            )}
        </div>
    );
}

/**
 * One entry of a Transcript. Memoised on the entry object: the reducer keeps untouched entries
 * identical, so a new item re-renders only the rows it changed.
 */
export const TranscriptEntryView = memo(function TranscriptEntryView({ entry }: { entry: TranscriptEntry }) {
    switch (entry.type) {
        case 'user':
            return <UserMessage entry={entry} />;
        case 'assistant':
            return (
                <div data-entry="assistant" className="min-w-0">
                    <Markdown>{entry.text}</Markdown>
                </div>
            );
        case 'thinking':
            return <Thinking entry={entry} />;
        case 'tool':
            return <ToolCall entry={entry} />;
        case 'waiting':
            return <WaitingPointCard entry={entry} />;
        case 'result':
            return <TurnResult entry={entry} />;
        case 'notice':
            return <Notice entry={entry} />;
    }
});
