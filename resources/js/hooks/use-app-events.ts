import { router } from '@inertiajs/react';
import { useEffect } from 'react';
import { openEventStream } from '@/lib/event-stream';

const reloadDelayMs = 300;
const sharedName = 'loom:events';

function openDirectly(onChange: () => void): () => void {
    return openEventStream({
        url: () => '/events',
        onUpdate: onChange,
        // Whatever happened while the stream was down was never announced.
        onOpen: (reconnected) => {
            if (reconnected) {
                onChange();
            }
        },
    });
}

/**
 * Calls `onChange` whenever `GET /events` reports a change, through one connection for all of the
 * browser's Loom tabs: a browser allows only six connections to a plain-HTTP host, and each open
 * stream holds one for as long as its tab lives. The tab that holds the Web Lock keeps the stream and
 * tells the others; when it closes, the next tab in line takes over.
 */
function subscribe(onChange: () => void): () => void {
    if (typeof navigator.locks === 'undefined' || typeof BroadcastChannel === 'undefined') {
        return openDirectly(onChange);
    }

    const channel = new BroadcastChannel(sharedName);
    const queue = new AbortController();
    let stopped = false;
    let closeStream: (() => void) | null = null;
    let release: (() => void) | null = null;

    channel.addEventListener('message', onChange);

    const lead = (tookOver: boolean) =>
        new Promise<void>((resolve) => {
            if (stopped) {
                resolve();
                return;
            }

            release = resolve;
            closeStream = openEventStream({
                url: () => '/events',
                onUpdate: () => {
                    onChange();
                    channel.postMessage(null);
                },
                // Nobody heard what happened between two connections, or between two leading tabs.
                onOpen: (reconnected) => {
                    channel.postMessage(null);
                    if (reconnected || tookOver) {
                        onChange();
                    }
                },
            });
        });

    void navigator.locks.request(sharedName, { ifAvailable: true }, (lock) => {
        if (lock !== null) {
            return lead(false);
        }

        // Another tab holds the stream: wait in line to take over when it goes away.
        if (!stopped) {
            navigator.locks.request(sharedName, { signal: queue.signal }, () => lead(true)).catch(() => undefined);
        }

        return undefined;
    });

    return () => {
        stopped = true;
        queue.abort();
        closeStream?.();
        release?.();
        channel.close();
    };
}

/**
 * Reloads the page's props when anything changed, for as long as the app layout is mounted.
 * A burst of events becomes one reload.
 */
export function useAppEvents(): void {
    useEffect(() => {
        let reloadTimer: number | undefined;

        const close = subscribe(() => {
            reloadTimer ??= window.setTimeout(() => {
                reloadTimer = undefined;
                // A background refresh must not wipe the validation errors the user is looking at.
                router.reload({ preserveErrors: true });
            }, reloadDelayMs);
        });

        return () => {
            close();
            window.clearTimeout(reloadTimer);
        };
    }, []);
}
