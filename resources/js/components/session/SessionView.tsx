import { ArrowDown } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Markdown } from '@/components/Markdown';
import { SessionActiveContext, TranscriptEntryView } from '@/components/session/entries';
import { SessionComposer } from '@/components/session/SessionComposer';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSessionStream } from '@/hooks/use-session-stream';
import { useStickToBottom } from '@/hooks/use-stick-to-bottom';
import { plural } from '@/lib/labels';
import { type TranscriptStore, useTranscript } from '@/lib/transcript-store';
import { cn } from '@/lib/utils';
import type { ClaudeInfo, PermissionMode, SessionSummary } from '@/types';

/** How many entries a Transcript opens with, and how many more each "show earlier" adds. */
const pageSize = 150;

/** The text block being written. It alone re-renders on a `delta`. */
function StreamingText({ store }: { store: TranscriptStore }) {
    const text = useTranscript(store, (state) => state.streaming);

    if (text === '') {
        return null;
    }

    return (
        <div data-entry="assistant" aria-busy="true" className="min-w-0">
            <Markdown>{text}</Markdown>
        </div>
    );
}

type TranscriptProps = {
    store: TranscriptStore;
    /** Reports the scroller, so "show earlier" can keep the reader's place. */
    scroller: () => HTMLDivElement | null;
};

/**
 * The entries of a Transcript. Mounted once the replay is in, it opens on the latest page of entries
 * and grows from there: live entries at the end, earlier ones on request.
 */
const Transcript = memo(function Transcript({ store, scroller }: TranscriptProps) {
    const entries = useTranscript(store, (state) => state.entries);
    const [start, setStart] = useState(() => Math.max(0, entries.length - pageSize));
    const distanceFromEnd = useRef<number | null>(null);

    const showEarlier = () => {
        const element = scroller();
        distanceFromEnd.current = element === null ? null : element.scrollHeight - element.scrollTop;
        setStart(Math.max(0, start - pageSize));
    };

    // Entries were added above the viewport: hold the reader where they were.
    useLayoutEffect(() => {
        const element = scroller();
        if (element !== null && distanceFromEnd.current !== null) {
            element.scrollTop = element.scrollHeight - distanceFromEnd.current;
        }
        distanceFromEnd.current = null;
    }, [start, scroller]);

    const visible = start === 0 ? entries : entries.slice(start);

    return (
        <>
            {start > 0 && (
                <div className="mb-4 flex justify-center">
                    <Button variant="outline" size="sm" onClick={showEarlier}>
                        Show {Math.min(pageSize, start)} earlier of {plural(start, 'hidden entry', 'hidden entries')}
                    </Button>
                </div>
            )}
            <div className="transcript-flow" role="log" aria-label="Transcript" aria-relevant="additions">
                {visible.map((entry) => (
                    <TranscriptEntryView key={entry.key} entry={entry} />
                ))}
                <StreamingText store={store} />
            </div>
        </>
    );
});

function TranscriptLoading() {
    return (
        <div role="status" aria-label="Loading the Transcript" className="flex flex-col gap-4">
            <Skeleton className="ml-auto h-9 w-2/5 rounded-2xl" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-4 w-2/3" />
        </div>
    );
}

function EmptyTranscript({ store, children }: { store: TranscriptStore; children: React.ReactNode }) {
    const empty = useTranscript(store, (state) => state.entries.length === 0 && state.streaming === '');

    return empty ? <div className="py-12 text-center text-sm text-muted-foreground">{children}</div> : null;
}

type SessionViewProps = {
    session: SessionSummary;
    claude: ClaudeInfo;
    className?: string;
};

function SessionViewBody({ session, claude, className }: SessionViewProps) {
    const { store, replayed, reconnecting } = useSessionStream(session.id, session.last_seq);
    const { scrollerRef, contentRef, atBottom, scrollToBottom } = useStickToBottom();

    // The stream's `state` items are the freshest word on the Session; a reload's props seed and
    // correct them, since `state` items are never replayed.
    useEffect(() => {
        store.apply([
            {
                seq: null,
                kind: 'state',
                data: { state: session.state, permission_mode: session.permission_mode },
                at: new Date().toISOString(),
            },
        ]);
    }, [store, session.state, session.permission_mode]);

    const live = useTranscript(store, (state) => state.live);
    const openWaitingPoints = useTranscript(store, (state) => state.openWaitingPoints);
    const state = live?.state ?? session.state;
    const permissionMode = live?.permission_mode ?? session.permission_mode;
    const status = { state, permission_mode: permissionMode };
    const active = state === 'working' || state === 'needs_you';

    const getScroller = useCallback(() => scrollerRef.current, [scrollerRef]);

    const setMode = useCallback(
        (mode: PermissionMode) => {
            store.apply([
                { seq: null, kind: 'state', data: { state, permission_mode: mode }, at: new Date().toISOString() },
            ]);
        },
        [store, state],
    );

    return (
        <div className={cn('relative flex min-h-0 min-w-0 flex-1 flex-col', className)}>
            {/* `relative`, so visually hidden text inside scrolls with the Transcript instead of stretching the page. */}
            <div ref={scrollerRef} className="relative min-h-0 flex-1 overflow-y-auto px-4" tabIndex={-1}>
                <div ref={contentRef} className="mx-auto w-full max-w-3xl pt-6 pb-4">
                    {replayed ? (
                        <SessionActiveContext value={active}>
                            <Transcript store={store} scroller={getScroller} />
                            <EmptyTranscript store={store}>
                                {state === 'ended'
                                    ? 'This Session ended before anything was said.'
                                    : 'Nothing here yet. Send a message to start.'}
                            </EmptyTranscript>
                        </SessionActiveContext>
                    ) : (
                        <TranscriptLoading />
                    )}
                </div>
            </div>

            <div className="relative">
                {!atBottom && (
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={scrollToBottom}
                        className="absolute -top-10 left-1/2 -translate-x-1/2 rounded-full shadow-sm"
                    >
                        <ArrowDown data-icon="inline-start" />
                        Jump to latest
                    </Button>
                )}
                <SessionComposer
                    sessionId={session.id}
                    status={status}
                    commands={claude.commands}
                    models={claude.models}
                    model={{ model: session.model ?? 'default', reasoningLevel: session.reasoning_level }}
                    openWaitingPoints={openWaitingPoints}
                    reconnecting={reconnecting}
                    onModeChange={setMode}
                    onSend={scrollToBottom}
                />
            </div>
        </div>
    );
}

/**
 * One Session: its Transcript, fed by the Session's event stream, over a docked composer. It fills
 * the height its parent gives it. Used by the Session page and embedded in the Effort page.
 */
export function SessionView(props: SessionViewProps) {
    // Keyed by Session, so switching Sessions starts from a clean Transcript and stream.
    return <SessionViewBody key={props.session.id} {...props} />;
}
