/**
 * Checks of how a Change is laid out in the Changes sheet, on Node's built-in runner: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filePatches, startsCollapsed } from './changes.ts';

const file = (path: string, added: number, removed: number) => ({
    path,
    old_path: null,
    status: 'modified' as const,
    added,
    removed,
    too_large: false,
});

void test('lockfiles start collapsed wherever they are, however small', () => {
    for (const path of [
        'Cargo.lock',
        'web/package-lock.json',
        'yarn.lock',
        'pnpm-lock.yaml',
        'bun.lock',
        'composer.lock',
        'Gemfile.lock',
        'poetry.lock',
        'go.sum',
    ]) {
        assert.equal(startsCollapsed(file(path, 1, 1)), true, path);
    }
});

void test('a diff of more than about a thousand changed lines starts collapsed', () => {
    assert.equal(startsCollapsed(file('src/big.rs', 600, 401)), true);
    assert.equal(startsCollapsed(file('src/big.rs', 600, 400)), false);
});

void test('other files start open', () => {
    assert.equal(startsCollapsed(file('src/Cargo.lock.rs', 3, 1)), false);
    assert.equal(startsCollapsed(file('docs/lock.md', 3, 1)), false);
});

void test('a patch is split into each file’s part, in order', () => {
    const first = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-a\n+diff --git inside a line\n';
    const second = 'diff --git a/b.txt b/b.txt\nnew file mode 100644\n--- /dev/null\n+++ b/b.txt\n@@ -0,0 +1 @@\n+b\n';

    assert.deepEqual(filePatches(first + second), [first, second]);
    assert.deepEqual(filePatches(''), []);
});
