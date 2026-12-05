/**
 * Checks of how the folder browser builds the paths of the folders it lists: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { childPath, projectPath } from './folders.ts';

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

void test('a path typed for a folder inside a Project is made relative to it, with forward slashes', () => {
    assert.equal(projectPath('C:\\work\\repo', 'src\\lib\\'), 'src/lib');
    assert.equal(projectPath('C:\\work\\repo', '/src//lib/'), 'src/lib');
    assert.equal(projectPath('C:\\work\\repo', './src/./lib'), 'src/lib');
    assert.equal(projectPath('C:\\work\\repo', 'c:\\Work\\Repo\\src\\lib'), 'src/lib');
    assert.equal(projectPath('/home/me/repo', '/home/me/repo/src'), 'src');
    assert.equal(projectPath('C:\\work\\repo', 'C:\\work\\repo'), '');
});
