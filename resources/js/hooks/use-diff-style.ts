import { useSyncExternalStore } from 'react';

export type DiffStyle = 'unified' | 'split';

const key = 'loom:diff-style';
const listeners = new Set<() => void>();

function read(): DiffStyle {
    try {
        return window.localStorage.getItem(key) === 'split' ? 'split' : 'unified';
    } catch {
        return 'unified';
    }
}

let current: DiffStyle | null = null;

function subscribe(listener: () => void): () => void {
    listeners.add(listener);

    // Another tab switching style is followed here too.
    const onStorage = (event: StorageEvent) => {
        if (event.key === key) {
            current = read();
            listener();
        }
    };
    window.addEventListener('storage', onStorage);

    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', onStorage);
    };
}

function snapshot(): DiffStyle {
    return (current ??= read());
}

function setDiffStyle(style: DiffStyle): void {
    current = style;

    try {
        window.localStorage.setItem(key, style);
    } catch {
        // Storage is blocked: the choice still holds for this visit.
    }

    for (const listener of listeners) {
        listener();
    }
}

/** The one Unified/Split choice every diff in Loom follows, remembered across visits. */
export function useDiffStyle(): [DiffStyle, (style: DiffStyle) => void] {
    const style = useSyncExternalStore(subscribe, snapshot, () => 'unified' as const);

    return [style, setDiffStyle];
}
