/**
 * Checks of how the folder browser builds the paths of the folders it lists: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { childPath } from './folders.ts';

void test('a folder inside a drive or a Unix root follows the root directly', () => {
    assert.equal(childPath('C:\\', 'code'), 'C:\\code');
    assert.equal(childPath('/', 'home'), '/home');
});

void test('a folder inside another is joined with the separator its parent uses', () => {
    assert.equal(childPath('C:\\code', 'loom'), 'C:\\code\\loom');
    assert.equal(childPath('\\\\server\\share', 'team'), '\\\\server\\share\\team');
    assert.equal(childPath('C:/code', 'loom'), 'C:/code/loom');
    assert.equal(childPath('/home/me', 'code'), '/home/me/code');
});
