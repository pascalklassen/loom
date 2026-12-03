import { Link } from '@inertiajs/react';
import { ExternalLink } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { changeTotals } from '@/components/changes/ChangedFiles';
import { ChangesSheet } from '@/components/changes/ChangesSheet';
import { LineCounts } from '@/components/changes/PatchDiff';
import { SessionSidePanelSheet } from '@/components/session/SessionSidePanel';
import { SessionView } from '@/components/session/SessionView';
import { SessionStateBadge, SessionStateIcon } from '@/components/SessionStateBadge';
import { sessionKindLabels, sessionStateLabels } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { ClaudeInfo, EffortSession } from '@/types';

const quietLink =
    'rounded-sm text-muted-foreground underline-offset-3 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50';

export function EmptyPane({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 p-8 text-center">
            <p className="text-sm font-medium">{title}</p>
            {children && <p className="max-w-sm text-sm text-balance text-muted-foreground">{children}</p>}
        </div>
    );
}

type SessionPaneProps = {
    /** The Sessions that belong in this pane, most recent first. The first one is shown until another is picked. */
    sessions: EffortSession[];
    claude: ClaudeInfo;
    /** Shown when there is no Session yet. */
    empty: ReactNode;
};

/** A Session embedded in an Effort's Stage panel, with a link to its own page. */
export function SessionPane({ sessions, claude, empty }: SessionPaneProps) {
    const [pickedId, setPickedId] = useState<number | null>(null);
    const [panelOpen, setPanelOpen] = useState(false);
    const [changesOpen, setChangesOpen] = useState(false);
    const [changesFile, setChangesFile] = useState<string | null>(null);
    const session = sessions.find((candidate) => candidate.id === pickedId) ?? sessions[0];

    if (session === undefined) {
        return <EmptyPane title="No Session yet">{empty}</EmptyPane>;
    }

    const changedFiles = session.changes.files;
    const totals = changeTotals(changedFiles);
    const openFile = (path: string) => {
        setPanelOpen(false);
        setChangesFile(path);
        setChangesOpen(true);
    };

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex h-9 shrink-0 items-center gap-2 border-b px-4 text-xs">
                {sessions.length > 1 ? (
                    <div
                        role="group"
                        aria-label="Sessions"
                        className="flex min-w-0 items-center gap-0.5 overflow-x-auto"
                    >
                        {sessions.map((candidate) => (
                            <button
                                key={candidate.id}
                                type="button"
                                aria-pressed={candidate.id === session.id}
                                onClick={() => setPickedId(candidate.id)}
                                title={candidate.title}
                                className={cn(
                                    'flex h-6 shrink-0 items-center gap-1.5 rounded-md px-2 font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                                    candidate.id === session.id ? 'bg-muted' : 'text-muted-foreground',
                                )}
                            >
                                <SessionStateIcon state={candidate.state} className="size-3" />
                                {sessionKindLabels[candidate.kind]}
                            </button>
                        ))}
                    </div>
                ) : (
                    <>
                        <span className="font-medium">{sessionKindLabels[session.kind]} Session</span>
                        <SessionStateBadge state={session.state} />
                    </>
                )}
                {changedFiles.length > 0 && (
                    <button
                        type="button"
                        onClick={() => setPanelOpen(true)}
                        title="Show the Session's changed files"
                        className={cn(quietLink, 'ml-auto flex shrink-0 items-center gap-1.5 no-underline!')}
                    >
                        {changedFiles.length} {changedFiles.length === 1 ? 'file' : 'files'}
                        <LineCounts added={totals.added} removed={totals.removed} />
                    </button>
                )}
                <Link
                    href={`/sessions/${session.id}`}
                    className={cn(
                        quietLink,
                        'flex shrink-0 items-center gap-1',
                        changedFiles.length === 0 && 'ml-auto',
                    )}
                >
                    Open Session
                    <ExternalLink aria-hidden="true" className="size-3" />
                </Link>
            </div>
            <SessionView session={session} claude={claude} />
            <SessionSidePanelSheet
                open={panelOpen}
                onOpenChange={setPanelOpen}
                session={session}
                details={session.details}
                changes={session.changes}
                claude={claude}
                onOpenFile={openFile}
            />
            <ChangesSheet
                open={changesOpen}
                onOpenChange={setChangesOpen}
                title={session.title}
                url={`/sessions/${session.id}/change`}
                file={changesFile}
                reloadKey={session.changes}
            />
        </div>
    );
}

/** Links to Sessions, for panels that mention a Session without embedding it. */
export function SessionLinks({ sessions }: { sessions: EffortSession[] }) {
    if (sessions.length === 0) {
        return null;
    }

    return (
        <ul className="divide-y overflow-hidden rounded-xl border">
            {sessions.map((session) => (
                <li key={session.id}>
                    <Link
                        href={`/sessions/${session.id}`}
                        className="flex items-center gap-3 px-4 py-2.5 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                    >
                        <SessionStateIcon state={session.state} />
                        <span className="min-w-0 flex-1 truncate">{session.title}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                            {sessionKindLabels[session.kind]} · {sessionStateLabels[session.state]}
                        </span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}

type SplitPanelProps = {
    session: ReactNode;
    aside: ReactNode;
    /** What the aside holds, for the switch shown when the two do not fit side by side. */
    asideLabel: string;
};

/** A Session beside what it is producing. Side by side on a wide window, one at a time on a narrow one. */
export function SplitPanel({ session, aside, asideLabel }: SplitPanelProps) {
    const [shown, setShown] = useState<'session' | 'aside'>('aside');

    return (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <div role="group" aria-label="Show" className="flex shrink-0 gap-1 border-b p-1.5 lg:hidden">
                {(['aside', 'session'] as const).map((side) => (
                    <button
                        key={side}
                        type="button"
                        aria-pressed={shown === side}
                        onClick={() => setShown(side)}
                        className={cn(
                            'h-7 flex-1 rounded-md text-xs font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                            shown === side ? 'bg-muted' : 'text-muted-foreground',
                        )}
                    >
                        {side === 'aside' ? asideLabel : 'Session'}
                    </button>
                ))}
            </div>
            <div
                className={cn(
                    'min-h-0 min-w-0 flex-1 flex-col lg:flex lg:border-r',
                    shown === 'session' ? 'flex' : 'hidden',
                )}
            >
                {session}
            </div>
            <div className={cn('min-h-0 min-w-0 flex-1 flex-col lg:flex', shown === 'aside' ? 'flex' : 'hidden')}>
                {aside}
            </div>
        </div>
    );
}

/** The aside of a split panel, or a whole panel: a scrolling body over an optional bar of actions that stays put. */
export function PanelColumn({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
    return (
        <>
            <div className="relative min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6">{children}</div>
            </div>
            {footer && (
                <div className="shrink-0 border-t bg-background">
                    <div className="mx-auto w-full max-w-3xl px-6 py-3">{footer}</div>
                </div>
            )}
        </>
    );
}

export { quietLink };
