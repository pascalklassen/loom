/**
 * Checks of how terminal colours in output are read, on Node's built-in runner: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAnsi, takeChars, visibleLength } from './ansi.ts';

const esc = '\u001b';

void test('plain text is one unstyled segment', () => {
    assert.deepEqual(parseAnsi('hello\nworld'), [{ text: 'hello\nworld', style: {} }]);
});

void test('colours and their reset become styled segments without escape codes', () => {
    assert.deepEqual(parseAnsi(`ok ${esc}[31mfailed${esc}[0m done`), [
        { text: 'ok ', style: {} },
        { text: 'failed', style: { fg: 1 } },
        { text: ' done', style: {} },
    ]);
});

void test('bold, bright colours and backgrounds combine until they are turned off', () => {
    assert.deepEqual(parseAnsi(`${esc}[1;92;41mA${esc}[39mB${esc}[22;49mC`), [
        { text: 'A', style: { bold: true, fg: 10, bg: 1 } },
        { text: 'B', style: { bold: true, bg: 1 } },
        { text: 'C', style: {} },
    ]);
});

void test('256 and true colours become exact colours, the first 16 stay terminal colours', () => {
    assert.deepEqual(parseAnsi(`${esc}[38;5;9mA${esc}[38;5;196mB${esc}[48;2;1;2;3mC`), [
        { text: 'A', style: { fg: 9 } },
        { text: 'B', style: { fg: 'rgb(255, 0, 0)' } },
        { text: 'C', style: { fg: 'rgb(255, 0, 0)', bg: 'rgb(1, 2, 3)' } },
    ]);
});

void test('other escape sequences are dropped', () => {
    const text = `${esc}[2K${esc}[1Gline${esc}]8;;https://x.test${esc}\\link${esc}]8;;${esc}\\${esc}(B end`;

    assert.deepEqual(parseAnsi(text), [{ text: 'linelink end', style: {} }]);
});

void test('the preview counts visible characters, not escape codes', () => {
    const segments = parseAnsi(`${esc}[32mabc${esc}[0mdef`);

    assert.equal(visibleLength(segments), 6);
    assert.deepEqual(takeChars(segments, 4), [
        { text: 'abc', style: { fg: 2 } },
        { text: 'd', style: {} },
    ]);
});
