import { useEffect, useState } from 'react';
import { openEventStream } from '@/lib/event-stream';
import { TranscriptStore } from '@/lib/transcript-store';
import type { StreamItem } from '@/types';

/** Items are reduced in batches this far apart: a replay of thousands, or a fast run of deltas, costs a few renders. */
const flushIntervalMs = 40;
/** A replay that never reaches the expected `seq` is taken as complete once the stream has been quiet this long. */
const replayQuietMs = 1_500;
/**
 * A tab hidden this long gives its connection back, and replays what it missed when it is shown again:
 * a browser allows only six connections to a plain-HTTP host, across all of its tabs.
 */
const hiddenGraceMs = 15_000;

export type SessionStream = {
    store: TranscriptStore;
    /** False until the stored Transcript has been replayed: render a loading state, not a half Transcript. */
    replayed: boolean;
    /** True while the connection is down and a reconnect is pending. */
    reconnecting: boolean;
};

/**
 * Feeds one Session's event stream into a `TranscriptStore`: a replay from the start, then live items.
 * After a drop, or after the tab was hidden for a while, it reconnects from the highest `seq` it has seen.
 */
export function useSessionStream(sessionId: number, lastSeqAtLoad: number): SessionStream {
    const [store] = useState(() => new TranscriptStore());
    // The prop grows with every reload; only its value at mount says how long the replay is.
    const [replayUntil] = useState(lastSeqAtLoad);
    const [replayed, setReplayed] = useState(replayUntil === 0);
    const [reconnecting, setReconnecting] = useState(false);

    useEffect(() => {
        let buffer: StreamItem[] = [];
        let flushTimer: number | undefined;
        let quietTimer: number | undefined;
        let settled = replayUntil === 0;

        const settle = () => {
            settled = true;
            window.clearTimeout(quietTimer);
            setReplayed(true);
        };

        const flush = () => {
            window.clearTimeout(flushTimer);
            flushTimer = undefined;
            if (buffer.length === 0) {
                return;
            }
            const items = buffer;
            buffer = [];
            store.apply(items);
            if (!settled && store.getState().lastSeq >= replayUntil) {
                settle();
            }
        };

        const settleWhenQuiet = () => {
            if (settled) {
                return;
            }
            window.clearTimeout(quietTimer);
            quietTimer = window.setTimeout(settle, replayQuietMs);
        };

        let close: (() => void) | null = null;
        let hiddenTimer: number | undefined;

        const open = () => {
            close ??= openEventStream({
                url: () => {
                    flush();
                    return `/sessions/${sessionId}/events?after=${store.getState().lastSeq}`;
                },
                onUpdate: (data) => {
                    let item: StreamItem;
                    try {
                        item = JSON.parse(data) as StreamItem;
                    } catch {
                        return;
                    }
                    buffer.push(item);
                    flushTimer ??= window.setTimeout(flush, flushIntervalMs);
                    settleWhenQuiet();
                },
                onOpen: () => {
                    setReconnecting(false);
                    settleWhenQuiet();
                },
                onDrop: () => {
                    flush();
                    setReconnecting(true);
                    settle();
                },
            });
        };

        const onVisibilityChange = () => {
            window.clearTimeout(hiddenTimer);

            if (document.visibilityState === 'visible') {
                open();
                return;
            }

            hiddenTimer = window.setTimeout(() => {
                flush();
                close?.();
                close = null;
                setReconnecting(false);
            }, hiddenGraceMs);
        };

        open();
        document.addEventListener('visibilitychange', onVisibilityChange);

        return () => {
            document.removeEventListener('visibilitychange', onVisibilityChange);
            close?.();
            window.clearTimeout(hiddenTimer);
            window.clearTimeout(flushTimer);
            window.clearTimeout(quietTimer);
        };
    }, [sessionId, replayUntil, store]);

    return { store, replayed, reconnecting };
}
