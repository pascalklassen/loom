import { useCallback, useState } from 'react';

function read(storage: () => Storage, key: string): string | null {
    try {
        return storage().getItem(key);
    } catch {
        return null;
    }
}

function write(storage: () => Storage, key: string, value: string | null): void {
    try {
        if (value === null || value === '') {
            storage().removeItem(key);
        } else {
            storage().setItem(key, value);
        }
    } catch {
        // Storage is full or blocked: the value still lives in state for this visit.
    }
}

function useStored(storage: () => Storage, key: string, fallback: string): [string, (value: string) => void] {
    const [value, setValue] = useState(() => (typeof window === 'undefined' ? null : read(storage, key)) ?? fallback);

    const set = useCallback(
        (next: string) => {
            setValue(next);
            write(storage, key, next);
        },
        [storage, key],
    );

    return [value, set];
}

const session = () => window.sessionStorage;
const local = () => window.localStorage;

/** Text that survives navigating away and back within this tab: an unsent message. */
export function useDraft(key: string): [string, (value: string) => void] {
    return useStored(session, `loom:draft:${key}`, '');
}

/** A choice remembered across visits: the last model, permission mode or Project picked. */
export function usePreference(key: string, fallback: string): [string, (value: string) => void] {
    return useStored(local, `loom:${key}`, fallback);
}
