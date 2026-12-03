/**
 * Checks of the `latest.json` an installed Loom reads to find its Updates: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { githubRepository, latestJson } from './latest.mjs';

void test('the repository is read from either kind of GitHub remote', () => {
    assert.equal(githubRepository('git@github.com:pascalklassen/loom.git'), 'pascalklassen/loom');
    assert.equal(githubRepository('https://github.com/pascalklassen/loom.git\n'), 'pascalklassen/loom');
    assert.equal(githubRepository('https://github.com/pascalklassen/loom'), 'pascalklassen/loom');
    assert.equal(githubRepository('https://gitlab.com/someone/loom.git'), null);
});

void test("latest.json points at the Release's installer, with its signature and notes", () => {
    const latest = latestJson({
        version: '0.2.0',
        notes: '### Features\n\n- Releases',
        signature: 'dW50cnVzdGVk...\n',
        repository: 'pascalklassen/loom',
        installer: 'Loom_0.2.0_x64-setup.exe',
        date: new Date('2026-12-03T17:00:00Z'),
    });

    assert.deepEqual(latest, {
        version: '0.2.0',
        notes: '### Features\n\n- Releases',
        pub_date: '2026-12-03T17:00:00.000Z',
        platforms: {
            'windows-x86_64': {
                signature: 'dW50cnVzdGVk...',
                url: 'https://github.com/pascalklassen/loom/releases/download/v0.2.0/Loom_0.2.0_x64-setup.exe',
            },
        },
    });
});
