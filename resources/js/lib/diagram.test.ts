/**
 * Checks of how a Deepening opportunity's Mermaid diagram falls back to its source, on Node's built-in runner: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawDiagram } from './diagram.ts';

const source = 'flowchart LR\n  a --> b';

void test('a diagram that renders is shown as the rendered SVG', async () => {
    const drawn = await drawDiagram(source, async (text) => `<svg data-source="${text.length}"></svg>`);

    assert.deepEqual(drawn, { kind: 'rendered', svg: `<svg data-source="${source.length}"></svg>` });
});

void test('a diagram that fails to parse is shown as its source', async () => {
    const drawn = await drawDiagram('flowchart LR\n  a -->', async () => {
        throw new Error('Parse error on line 2');
    });

    assert.deepEqual(drawn, { kind: 'source', source: 'flowchart LR\n  a -->' });
});
