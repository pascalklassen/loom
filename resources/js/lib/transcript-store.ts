import { useSyncExternalStore } from 'react';
import { emptyTranscript, reduceTranscript, type TranscriptState } from '@/lib/transcript';
import type { StreamItem } from '@/types';

/**
 * Holds one Session's Transcript outside React, so each component subscribes to the slice it shows:
 * a `delta` re-renders the streaming bubble and nothing else.
 */
export class TranscriptStore {
    private state: TranscriptState = emptyTranscript;
    private listeners = new Set<() => void>();

    getState = (): TranscriptState => this.state;

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    apply(items: readonly StreamItem[]): void {
        const next = reduceTranscript(this.state, items);
        if (next === this.state) {
            return;
        }
        this.state = next;
        for (const listener of this.listeners) {
            listener();
        }
    }
}

/** Subscribes to one slice of the Transcript. The selector must return a value that is stable between changes. */
export function useTranscript<T>(store: TranscriptStore, selector: (state: TranscriptState) => T): T {
    return useSyncExternalStore(
        store.subscribe,
        () => selector(store.getState()),
        () => selector(store.getState()),
    );
}
