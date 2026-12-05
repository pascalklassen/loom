/**
 * Checks of how the Snapshot path tree turns checks into the paths it saves: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkState, uncheck } from './selection.ts';

const tree: Record<string, string[]> = {
    '': ['docs', 'src', 'tools'],
    src: ['app', 'lib', 'test'],
    'src/lib': ['core', 'io'],
};
const childrenOf = (folder: string) => tree[folder];

void test('checking a folder saves only that folder', () => {
    assert.deepEqual(check([], 'src'), ['src']);
    assert.deepEqual(check(['docs'], 'src/lib'), ['docs', 'src/lib']);
});

void test('checking a folder replaces its selected descendants', () => {
    assert.deepEqual(check(['src/lib/core', 'docs', 'src/app'], 'src'), ['docs', 'src']);
});

void test('a folder whose name only starts like a checked one is not its descendant', () => {
    assert.deepEqual(check(['src-old'], 'src'), ['src-old', 'src']);
    assert.equal(checkState(['src-old'], 'src'), 'unchecked');
});

void test('checking a folder inside a checked one changes nothing', () => {
    assert.deepEqual(check(['src'], 'src/lib'), ['src']);
});

void test('the folders inside a checked folder show as checked', () => {
    assert.equal(checkState(['src'], 'src'), 'checked');
    assert.equal(checkState(['src'], 'src/lib/core'), 'checked');
    assert.equal(checkState(['src'], 'docs'), 'unchecked');
});

void test('a folder with only some of its descendants selected is indeterminate, up to the root', () => {
    const selection = ['src/lib/core'];

    assert.equal(checkState(selection, 'src/lib'), 'indeterminate');
    assert.equal(checkState(selection, 'src'), 'indeterminate');
    assert.equal(checkState(selection, ''), 'indeterminate');
    assert.equal(checkState(selection, 'src/lib/io'), 'unchecked');
});

void test('unchecking a folder removes it and everything selected under it', () => {
    assert.deepEqual(uncheck(['docs', 'src'], 'src', childrenOf), ['docs']);
    assert.deepEqual(uncheck(['docs', 'src/lib/core', 'src/app'], 'src', childrenOf), ['docs']);
});

void test('unchecking a folder inside a checked one keeps the rest of the checked folder', () => {
    assert.deepEqual(uncheck(['docs', 'src'], 'src/lib/io', childrenOf), [
        'docs',
        'src/app',
        'src/test',
        'src/lib/core',
    ]);
});
