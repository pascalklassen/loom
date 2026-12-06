import type {
    NoticeLevel,
    Patch,
    PermissionMode,
    SessionState,
    StreamItem,
    WaitingPoint,
    WaitingPointOutcome,
} from '@/types';

/**
 * The Transcript model: what a Session's event stream reduces to. `reduceTranscript` is pure and keeps
 * every entry it does not touch identical (`===`), so memoised rows skip re-rendering.
 */

type EntryBase = { key: string; at: string };

export type UserEntry = EntryBase & { type: 'user'; text: string };
export type AssistantEntry = EntryBase & { type: 'assistant'; text: string };
export type ThinkingEntry = EntryBase & { type: 'thinking'; text: string };
export type ToolResult = { content: string; isError: boolean; patch: Patch | null; patchTooLarge: boolean };
export type ToolEntry = EntryBase & {
    type: 'tool';
    id: string;
    name: string;
    input: unknown;
    result: ToolResult | null;
    /** What a sub-agent did inside this tool call. */
    children: readonly TranscriptEntry[];
};
export type WaitingEntry = EntryBase & {
    type: 'waiting';
    point: WaitingPoint;
    resolution: { outcome: WaitingPointOutcome; note: string | null } | null;
};
export type ResultEntry = EntryBase & {
    type: 'result';
    isError: boolean;
    subtype: string;
    errors: string[];
    durationMs: number | null;
    costUsd: number | null;
};
export type NoticeEntry = EntryBase & {
    type: 'notice';
    text: string;
    level: NoticeLevel;
    /** The Profile the user must log in to before the Session can carry on. */
    login: number | null;
};

export type TranscriptEntry =
    | UserEntry
    | AssistantEntry
    | ThinkingEntry
    | ToolEntry
    | WaitingEntry
    | ResultEntry
    | NoticeEntry;

export type LiveStatus = { state: SessionState; permission_mode: PermissionMode };

export type TranscriptState = {
    entries: readonly TranscriptEntry[];
    /** The text block being written right now; empty when there is none. */
    streaming: string;
    /** The highest `seq` reduced so far: what a reconnect passes as `after`. */
    lastSeq: number;
    /** The Session's state as last reported by a `state` item, or null before the first one. */
    live: LiveStatus | null;
    /** Waiting points not yet resolved. */
    openWaitingPoints: number;
    /** Where each tool call sits: the index path from `entries` down through `children`. */
    toolPaths: ReadonlyMap<string, readonly number[]>;
    /** The index in `entries` of each Waiting point. */
    waitingIndexes: ReadonlyMap<number, number>;
};

export const emptyTranscript: TranscriptState = {
    entries: [],
    streaming: '',
    lastSeq: 0,
    live: null,
    openWaitingPoints: 0,
    toolPaths: new Map(),
    waitingIndexes: new Map(),
};

/** Entries only ever get appended, so an index path stays valid for the life of the Transcript. */
function updateAt(
    entries: readonly TranscriptEntry[],
    path: readonly number[],
    depth: number,
    update: (entry: TranscriptEntry) => TranscriptEntry,
): TranscriptEntry[] {
    const copy = entries.slice();
    const index = path[depth];
    const target = copy[index];

    if (depth === path.length - 1) {
        copy[index] = update(target);
    } else if (target.type === 'tool') {
        copy[index] = { ...target, children: updateAt(target.children, path, depth + 1, update) };
    }

    return copy;
}

/**
 * Reduces a batch of stream items into the Transcript. Returns the same state when nothing changed.
 * Items already seen (a `seq` at or below `lastSeq`) are dropped, so a replay after a reconnect is safe.
 */
export function reduceTranscript(state: TranscriptState, items: readonly StreamItem[]): TranscriptState {
    let { streaming, lastSeq, live, openWaitingPoints } = state;

    // Copied on first write, then mutated for the rest of the batch: a replay of thousands of items
    // would otherwise copy the whole Transcript once per item.
    let entries: TranscriptEntry[] | null = null;
    let toolPaths: Map<string, readonly number[]> | null = null;
    let waitingIndexes: Map<number, number> | null = null;

    const root = () => (entries ??= state.entries.slice());
    const paths = () => (toolPaths ??= new Map(state.toolPaths));
    const waiting = () => (waitingIndexes ??= new Map(state.waitingIndexes));
    const pathOf = (toolUseId: string | null) =>
        toolUseId === null ? undefined : (toolPaths ?? state.toolPaths).get(toolUseId);

    const update = (path: readonly number[], change: (entry: TranscriptEntry) => TranscriptEntry) => {
        const list = root();
        const [head, ...rest] = path;
        const target = list[head];

        if (rest.length === 0) {
            list[head] = change(target);
        } else if (target.type === 'tool') {
            list[head] = { ...target, children: updateAt(target.children, path, 1, change) };
        }
    };

    /** Appends under the tool call a sub-agent runs in, or at the top level. Returns the new path. */
    const append = (entry: TranscriptEntry, parentToolUseId: string | null): readonly number[] => {
        const parentPath = pathOf(parentToolUseId);

        if (parentPath === undefined) {
            return [root().push(entry) - 1];
        }

        let index = 0;
        update(parentPath, (parent) => {
            if (parent.type !== 'tool') {
                return parent;
            }
            index = parent.children.length;
            return { ...parent, children: [...parent.children, entry] };
        });

        return [...parentPath, index];
    };

    for (const item of items) {
        if (item.seq !== null) {
            if (item.seq <= lastSeq) {
                continue;
            }
            lastSeq = item.seq;
        }

        const key = `e${item.seq ?? 'x'}`;

        switch (item.kind) {
            case 'user':
                append({ type: 'user', key, at: item.at, text: item.data.text }, null);
                break;

            case 'assistant_text':
                streaming = '';
                if (item.data.text.trim() !== '') {
                    append({ type: 'assistant', key, at: item.at, text: item.data.text }, item.data.parent_tool_use_id);
                }
                break;

            case 'thinking':
                if (item.data.text.trim() !== '') {
                    append({ type: 'thinking', key, at: item.at, text: item.data.text }, null);
                }
                break;

            case 'tool_use': {
                if (pathOf(item.data.id) !== undefined) {
                    break;
                }
                const path = append(
                    {
                        type: 'tool',
                        key,
                        at: item.at,
                        id: item.data.id,
                        name: item.data.name,
                        input: item.data.input,
                        result: null,
                        children: [],
                    },
                    item.data.parent_tool_use_id,
                );
                paths().set(item.data.id, path);
                break;
            }

            case 'tool_result': {
                const path = pathOf(item.data.tool_use_id);
                if (path === undefined) {
                    break;
                }
                const result: ToolResult = {
                    content: item.data.content,
                    isError: item.data.is_error,
                    patch: item.data.patch ?? null,
                    patchTooLarge: item.data.patch_too_large ?? false,
                };
                update(path, (entry) => (entry.type === 'tool' ? { ...entry, result } : entry));
                break;
            }

            case 'waiting_point': {
                if ((waitingIndexes ?? state.waitingIndexes).has(item.data.id)) {
                    break;
                }
                const [index] = append({ type: 'waiting', key, at: item.at, point: item.data, resolution: null }, null);
                waiting().set(item.data.id, index);
                openWaitingPoints += 1;
                break;
            }

            case 'waiting_point_resolved': {
                const index = (waitingIndexes ?? state.waitingIndexes).get(item.data.id);
                if (index === undefined) {
                    break;
                }
                const resolution = { outcome: item.data.outcome, note: item.data.note };
                update([index], (entry) => {
                    if (entry.type !== 'waiting' || entry.resolution !== null) {
                        return entry;
                    }
                    openWaitingPoints -= 1;
                    return { ...entry, resolution };
                });
                break;
            }

            case 'result':
                streaming = '';
                append(
                    {
                        type: 'result',
                        key,
                        at: item.at,
                        isError: item.data.is_error,
                        subtype: item.data.subtype,
                        errors: item.data.errors,
                        durationMs: item.data.duration_ms,
                        costUsd: item.data.cost_usd,
                    },
                    null,
                );
                break;

            case 'notice':
                append(
                    {
                        type: 'notice',
                        key,
                        at: item.at,
                        text: item.data.text,
                        level: item.data.level,
                        login: item.data.login ?? null,
                    },
                    null,
                );
                break;

            case 'delta':
                streaming += item.data.text;
                break;

            case 'state':
                if (
                    live === null ||
                    live.state !== item.data.state ||
                    live.permission_mode !== item.data.permission_mode
                ) {
                    live = { state: item.data.state, permission_mode: item.data.permission_mode };
                }
                // A turn that is over will never finish the text block it was writing.
                if (item.data.state !== 'working' && item.data.state !== 'needs_you') {
                    streaming = '';
                }
                break;

            default:
                // A kind this build does not know: skip it rather than break the Transcript.
                break;
        }
    }

    if (
        entries === null &&
        toolPaths === null &&
        waitingIndexes === null &&
        streaming === state.streaming &&
        lastSeq === state.lastSeq &&
        live === state.live
    ) {
        return state;
    }

    return {
        entries: entries ?? state.entries,
        streaming,
        lastSeq,
        live,
        openWaitingPoints,
        toolPaths: toolPaths ?? state.toolPaths,
        waitingIndexes: waitingIndexes ?? state.waitingIndexes,
    };
}

/** How many entries a tool call holds, counting everything nested inside its sub-agents. */
export function countNested(entry: ToolEntry): number {
    let count = 0;
    for (const child of entry.children) {
        count += 1;
        if (child.type === 'tool') {
            count += countNested(child);
        }
    }
    return count;
}
