/**
 * Checks of turning Claude Code's patches into patch text, on Node's built-in runner: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { patchCounts, patchText } from './patch.ts';

void test('an edit reads as a unified diff of the file', () => {
    const text = patchText({
        path: 'src/notes.txt',
        hunks: [
            {
                old_start: 1,
                old_lines: 3,
                new_start: 1,
                new_lines: 3,
                lines: [' first', '-second', '+SECOND', ' third'],
            },
            { old_start: 10, old_lines: 1, new_start: 10, new_lines: 2, lines: [' ten', '+eleven'] },
        ],
    });

    assert.equal(
        text,
        [
            'diff --git a/src/notes.txt b/src/notes.txt',
            '--- a/src/notes.txt',
            '+++ b/src/notes.txt',
            '@@ -1,3 +1,3 @@',
            ' first',
            '-second',
            '+SECOND',
            ' third',
            '@@ -10 +10,2 @@',
            ' ten',
            '+eleven',
            '',
        ].join('\n'),
    );
});

void test('a created file reads as a new file, without the marker of a missing last newline', () => {
    const text = patchText({
        path: 'new.rs',
        hunks: [
            {
                old_start: 0,
                old_lines: 0,
                new_start: 1,
                new_lines: 1,
                lines: ['+fn main() {}', '\\ No newline at end of file'],
            },
        ],
    });

    assert.equal(
        text,
        [
            'diff --git a/new.rs b/new.rs',
            'new file mode 100644',
            '--- /dev/null',
            '+++ b/new.rs',
            '@@ -0,0 +1 @@',
            '+fn main() {}',
            '',
        ].join('\n'),
    );
});

void test('a Windows path keeps forward slashes in the patch', () => {
    const text = patchText({ path: 'C:\\repo\\a.ts', hunks: [] });

    assert.equal(
        text,
        ['diff --git a/C:/repo/a.ts b/C:/repo/a.ts', '--- a/C:/repo/a.ts', '+++ b/C:/repo/a.ts', ''].join('\n'),
    );
});

void test('counts the lines a patch adds and removes', () => {
    const counts = patchCounts({
        path: 'a.txt',
        hunks: [
            { old_start: 1, old_lines: 3, new_start: 1, new_lines: 4, lines: [' a', '-b', '+B', '+C', ' d'] },
            { old_start: 9, old_lines: 1, new_start: 10, new_lines: 0, lines: ['-z', '\\ No newline at end of file'] },
        ],
    });

    assert.deepEqual(counts, { added: 2, removed: 2 });
});
