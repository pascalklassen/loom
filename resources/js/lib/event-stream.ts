type EventStreamOptions = {
    /** Called on every (re)connect, so the URL can carry how far the last connection got. */
    url: () => string;
    /** The `data` of one `update` event. */
    onUpdate: (data: string) => void;
    onOpen?: (reconnected: boolean) => void;
    /** The connection dropped; a reconnect is already scheduled. */
    onDrop?: () => void;
};

const firstRetryMs = 1_000;
const maxRetryMs = 15_000;

/**
 * Opens a server-sent event stream of `update` events and keeps it open: when it errors it reconnects
 * with a backoff, rather than leaving that to the browser, which gives up on a non-200 answer.
 * Returns the function that closes it for good.
 */
export function openEventStream({ url, onUpdate, onOpen, onDrop }: EventStreamOptions): () => void {
    let source: EventSource | null = null;
    let retryTimer: number | undefined;
    let attempt = 0;
    let opened = false;
    let closed = false;

    const connect = () => {
        const current = new EventSource(url());
        source = current;

        current.addEventListener('open', () => {
            attempt = 0;
            onOpen?.(opened);
            opened = true;
        });

        current.addEventListener('update', (event) => {
            onUpdate(event.data);
        });

        current.addEventListener('error', () => {
            current.close();
            if (closed || source !== current) {
                return;
            }
            source = null;
            onDrop?.();
            const delay = Math.min(firstRetryMs * 2 ** attempt, maxRetryMs);
            attempt += 1;
            retryTimer = window.setTimeout(connect, delay);
        });
    };

    connect();

    return () => {
        closed = true;
        window.clearTimeout(retryTimer);
        source?.close();
        source = null;
    };
}
