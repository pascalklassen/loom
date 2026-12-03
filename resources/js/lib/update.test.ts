/**
 * Checks of how the Update notice says what it waits for: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underWayText } from './update.ts';

void test('an Update names everything it waits for', () => {
    assert.equal(underWayText({ sessions: 2, gates: 1, releases: 1 }), '2 Sessions, 1 Gate and 1 Release');
    assert.equal(underWayText({ sessions: 1, gates: 0, releases: 1 }), '1 Session and 1 Release');
    assert.equal(underWayText({ sessions: 0, gates: 3, releases: 0 }), '3 Gates');
    assert.equal(underWayText({ sessions: 0, gates: 0, releases: 0 }), null);
});
