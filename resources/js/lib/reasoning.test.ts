/**
 * Checks of how the Reasoning level follows a change of model, on Node's built-in runner: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClaudeModel } from '../types/index.ts';
import { levelFor } from './reasoning.ts';

const model = (reasoning_levels: string[]): ClaudeModel => ({
    value: 'any',
    label: 'Any',
    reasoning_levels,
    more: false,
});

const opus = model(['low', 'medium', 'high', 'xhigh', 'max']);
const sonnet = model(['low', 'medium', 'high', 'max']);
const haiku = model([]);

void test('a level the new model supports is kept', () => {
    assert.equal(levelFor(sonnet, 'max'), 'max');
});

void test('a level the new model lacks drops to the nearest one below', () => {
    assert.equal(levelFor(sonnet, 'xhigh'), 'high');
});

void test('a model without levels has none', () => {
    assert.equal(levelFor(haiku, 'high'), null);
});

void test('with nothing remembered the level starts at high', () => {
    assert.equal(levelFor(opus, null), 'high');
});

void test('a model whose levels all lie above the wanted one takes its lowest', () => {
    assert.equal(levelFor(model(['high', 'max']), 'low'), 'high');
});
