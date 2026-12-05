/**
 * Checks of the Transcript reducer, on Node's built-in runner: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StreamItem, WaitingPoint } from '../types/index.ts';
import { countNested, emptyTranscript, reduceTranscript, type ToolEntry, type TranscriptEntry } from './transcript.ts';

const at = '2026-12-03T10:00:00Z';

let seq = 0;
const next = () => (seq += 1);

const user = (text: string): StreamItem => ({ seq: next(), kind: 'user', data: { text }, at });
const text = (value: string, parent: string | null = null): StreamItem => ({
    seq: next(),
    kind: 'assistant_text',
    data: { text: value, parent_tool_use_id: parent },
    at,
});
const toolUse = (id: string, name: string, parent: string | null = null): StreamItem => ({
    seq: next(),
    kind: 'tool_use',
    data: { id, name, input: { command: `run ${id}` }, parent_tool_use_id: parent },
    at,
});
const toolResult = (id: string, content: string, isError = false, parent: string | null = null): StreamItem => ({
    seq: next(),
    kind: 'tool_result',
    data: { tool_use_id: id, content, is_error: isError, parent_tool_use_id: parent },
    at,
});
const delta = (value: string): StreamItem => ({ seq: null, kind: 'delta', data: { text: value }, at });
const waitingPoint = (point: WaitingPoint): StreamItem => ({ seq: next(), kind: 'waiting_point', data: point, at });

function tool(entry: TranscriptEntry | undefined): ToolEntry {
    assert.ok(entry && entry.type === 'tool', 'expected a tool entry');
    return entry;
}

void test('pairs a tool result with its tool call and leaves other entries untouched', () => {
    const before = reduceTranscript(emptyTranscript, [user('hi'), toolUse('a', 'Bash'), toolUse('b', 'Read')]);
    const after = reduceTranscript(before, [toolResult('a', 'ok')]);

    assert.equal(after.entries.length, 3);
    assert.deepEqual(tool(after.entries[1]).result, {
        content: 'ok',
        isError: false,
        patch: null,
        patchTooLarge: false,
    });
    assert.equal(tool(after.entries[2]).result, null);
    assert.equal(after.entries[0], before.entries[0], 'the user entry keeps its identity');
    assert.equal(after.entries[2], before.entries[2], 'the other tool call keeps its identity');
    assert.notEqual(after.entries[1], before.entries[1]);
});

void test("attaches a tool result's patch to its tool call", () => {
    const patch = {
        path: '/repo/notes.txt',
        hunks: [{ old_start: 1, old_lines: 1, new_start: 1, new_lines: 1, lines: ['-a', '+b'] }],
    };
    const state = reduceTranscript(emptyTranscript, [
        toolUse('a', 'Edit'),
        {
            seq: next(),
            kind: 'tool_result',
            data: { tool_use_id: 'a', content: 'ok', is_error: false, parent_tool_use_id: null, patch },
            at,
        },
        toolUse('b', 'Write'),
        {
            seq: next(),
            kind: 'tool_result',
            data: { tool_use_id: 'b', content: 'ok', is_error: false, parent_tool_use_id: null, patch_too_large: true },
            at,
        },
        toolUse('c', 'Edit'),
        toolResult('c', 'ok'),
    ]);

    assert.deepEqual(tool(state.entries[0]).result, { content: 'ok', isError: false, patch, patchTooLarge: false });
    assert.deepEqual(tool(state.entries[1]).result, {
        content: 'ok',
        isError: false,
        patch: null,
        patchTooLarge: true,
    });
    assert.deepEqual(tool(state.entries[2]).result, {
        content: 'ok',
        isError: false,
        patch: null,
        patchTooLarge: false,
    });
});

void test('ignores a result for a tool call it never saw', () => {
    const before = reduceTranscript(emptyTranscript, [user('hi')]);
    const after = reduceTranscript(before, [toolResult('ghost', 'boo')]);

    assert.equal(after.entries, before.entries);
});

void test('nests sub-agent items under their parent tool call, to any depth', () => {
    const state = reduceTranscript(emptyTranscript, [
        toolUse('task', 'Task'),
        text('Looking around.', 'task'),
        toolUse('inner', 'Task', 'task'),
        toolUse('leaf', 'Grep', 'inner'),
        toolResult('leaf', 'three matches', false, 'inner'),
        toolResult('inner', 'done', false, 'task'),
        toolResult('task', 'report'),
        text('The sub-agent is finished.'),
    ]);

    assert.equal(state.entries.length, 2);
    const task = tool(state.entries[0]);
    assert.equal(task.children.length, 2);
    assert.equal(task.children[0].type, 'assistant');
    const inner = tool(task.children[1]);
    assert.deepEqual(tool(inner.children[0]).result, {
        content: 'three matches',
        isError: false,
        patch: null,
        patchTooLarge: false,
    });
    assert.equal(inner.result?.content, 'done');
    assert.equal(task.result?.content, 'report');
    assert.equal(countNested(task), 3);
    assert.deepEqual(state.toolPaths.get('leaf'), [0, 1, 0]);
});

void test('reduces the same Transcript whether items arrive in one batch or one by one', () => {
    const items = [
        user('go'),
        toolUse('task', 'Task'),
        toolUse('one', 'Read', 'task'),
        toolResult('one', 'contents', false, 'task'),
        toolUse('two', 'Bash', 'task'),
        toolResult('two', 'boom', true, 'task'),
        toolResult('task', 'report'),
        text('Done.'),
    ];

    const batched = reduceTranscript(emptyTranscript, items);
    const single = items.reduce((state, item) => reduceTranscript(state, [item]), emptyTranscript);

    assert.deepEqual(single, batched);
});

void test('puts an item whose parent is unknown at the top level', () => {
    const state = reduceTranscript(emptyTranscript, [toolUse('orphan', 'Read', 'missing')]);

    assert.equal(state.entries.length, 1);
    assert.deepEqual(state.toolPaths.get('orphan'), [0]);
});

void test('grows a streaming bubble from deltas and discards it when the text block lands', () => {
    const typing = reduceTranscript(emptyTranscript, [user('hi'), delta('Hel'), delta('lo')]);
    assert.equal(typing.streaming, 'Hello');
    assert.equal(typing.entries.length, 1);

    const more = reduceTranscript(typing, [delta(' there')]);
    assert.equal(more.entries, typing.entries, 'a delta leaves the entries untouched');
    assert.equal(more.streaming, 'Hello there');

    const landed = reduceTranscript(more, [text('Hello there')]);
    assert.equal(landed.streaming, '');
    assert.equal(landed.entries.length, 2);
    assert.equal(landed.entries[1].type, 'assistant');
});

void test('discards the streaming bubble when the turn ends without its text block', () => {
    const typing = reduceTranscript(emptyTranscript, [delta('half a sen')]);

    const interrupted = reduceTranscript(typing, [
        { seq: null, kind: 'state', data: { state: 'interrupted', permission_mode: 'default' }, at },
    ]);
    assert.equal(interrupted.streaming, '');
    assert.deepEqual(interrupted.live, { state: 'interrupted', permission_mode: 'default' });

    const needsYou = reduceTranscript(typing, [
        { seq: null, kind: 'state', data: { state: 'needs_you', permission_mode: 'plan' }, at },
    ]);
    assert.equal(needsYou.streaming, 'half a sen');

    const ended = reduceTranscript(typing, [
        {
            seq: next(),
            kind: 'result',
            data: {
                is_error: true,
                subtype: 'error_during_execution',
                errors: ['boom'],
                duration_ms: 12,
                cost_usd: null,
            },
            at,
        },
    ]);
    assert.equal(ended.streaming, '');
    assert.equal(ended.entries[0].type, 'result');
});

void test('opens a Waiting point and resolves it in place', () => {
    const open = reduceTranscript(emptyTranscript, [
        user('hi'),
        waitingPoint({
            id: 7,
            kind: 'permission',
            tool_name: 'Bash',
            input: { command: 'rm -rf build' },
            description: null,
            can_always_allow: true,
        }),
        waitingPoint({ id: 8, kind: 'round', questions: [] }),
    ]);
    assert.equal(open.openWaitingPoints, 2);

    const resolved = reduceTranscript(open, [
        { seq: next(), kind: 'waiting_point_resolved', data: { id: 7, outcome: 'denied', note: 'not now' }, at },
    ]);
    const entry = resolved.entries[1];
    assert.ok(entry.type === 'waiting');
    assert.deepEqual(entry.resolution, { outcome: 'denied', note: 'not now' });
    assert.equal(resolved.openWaitingPoints, 1);
    assert.equal(resolved.entries[2], open.entries[2], 'the other Waiting point keeps its identity');

    const again = reduceTranscript(resolved, [
        { seq: next(), kind: 'waiting_point_resolved', data: { id: 7, outcome: 'allowed', note: null }, at },
        { seq: next(), kind: 'waiting_point_resolved', data: { id: 99, outcome: 'cancelled', note: null }, at },
    ]);
    assert.equal(again.openWaitingPoints, 1, 'resolving twice, or resolving an unknown one, changes nothing');
    assert.equal(again.entries[1], resolved.entries[1]);
});

void test("keeps an Architecture scan's report on its entry once it is answered", () => {
    const opportunity = {
        title: 'Deepen the hub',
        files: ['src/sessions/mod.rs'],
        problem: 'Shallow.',
        change: 'Deepen it.',
        benefits: 'Testable.',
        strength: 'strong' as const,
        adr_conflict: null,
        before: null,
        after: null,
    };
    const open = reduceTranscript(emptyTranscript, [
        waitingPoint({ id: 9, kind: 'scan', opportunities: [opportunity], top: 1 }),
    ]);

    const answered = reduceTranscript(open, [
        {
            seq: next(),
            kind: 'waiting_point_resolved',
            data: { id: 9, outcome: 'answered', note: 'None of these' },
            at,
        },
    ]);
    const entry = answered.entries[0];
    assert.ok(entry.type === 'waiting' && entry.point.kind === 'scan');
    assert.deepEqual(entry.point.opportunities, [opportunity]);
    assert.equal(entry.point.top, 1);
    assert.equal(answered.openWaitingPoints, 0);
});

void test('drops items it has already seen, so a replay after a reconnect is safe', () => {
    const first = user('one');
    const second = text('two');
    const state = reduceTranscript(emptyTranscript, [first, second]);

    const replayed = reduceTranscript(state, [first, second]);
    assert.equal(replayed, state, 'nothing changed, so the state is the same object');

    const third = user('three');
    const caughtUp = reduceTranscript(state, [second, third]);
    assert.equal(caughtUp.entries.length, 3);
    assert.equal(caughtUp.lastSeq, third.seq);
});

void test('shows nothing for empty thinking and empty text blocks', () => {
    const state = reduceTranscript(emptyTranscript, [
        { seq: next(), kind: 'thinking', data: { text: '' }, at },
        text('  \n'),
        { seq: next(), kind: 'thinking', data: { text: 'Weighing it up.' }, at },
    ]);

    assert.equal(state.entries.length, 1);
    assert.equal(state.entries[0].type, 'thinking');
});

void test('skips a kind it does not know', () => {
    const unknown = { seq: next(), kind: 'telepathy', data: {}, at } as unknown as StreamItem;
    const state = reduceTranscript(emptyTranscript, [unknown, user('still here')]);

    assert.equal(state.entries.length, 1);
});

void test('keeps the live state object stable when a state item repeats it', () => {
    const working: StreamItem = { seq: null, kind: 'state', data: { state: 'working', permission_mode: 'auto' }, at };
    const state = reduceTranscript(emptyTranscript, [working]);

    assert.equal(reduceTranscript(state, [working]), state);
});

void test('reduces a replay of ten thousand items in one batch', () => {
    const items: StreamItem[] = [];
    for (let index = 0; index < 2500; index += 1) {
        items.push(user(`message ${index}`), toolUse(`t${index}`, 'Bash'), toolResult(`t${index}`, 'ok'), text('ok'));
    }

    const started = performance.now();
    const state = reduceTranscript(emptyTranscript, items);
    const elapsed = performance.now() - started;

    assert.equal(state.entries.length, 7500);
    assert.ok(elapsed < 500, `took ${elapsed.toFixed(0)}ms`);
});
