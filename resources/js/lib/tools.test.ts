/**
 * Checks of how a tool's input is shown, on Node's built-in runner: `npm run test:js`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toolInputView } from './tools.ts';

void test('a Bash command is highlighted as shell', () => {
    assert.deepEqual(toolInputView('Bash', { command: 'ls -la', description: 'List files' }), {
        type: 'command',
        command: 'ls -la',
        description: 'List files',
        language: 'bash',
    });
});

void test('a PowerShell command is highlighted as PowerShell', () => {
    assert.deepEqual(toolInputView('PowerShell', { command: 'Get-ChildItem' }), {
        type: 'command',
        command: 'Get-ChildItem',
        description: null,
        language: 'powershell',
    });
});
