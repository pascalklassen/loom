// Stands in for Claude Code in tests: speaks the same stream-json protocol over stdin and stdout,
// with replies chosen by words in the prompt. Shapes follow a capture of the real CLI (2.1.335);
// the `tool_use_result` of Edit and Write, a capture of 2.1.336.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const args = process.argv.slice(2);
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const sessionId = after('--session-id') ?? after('--resume') ?? 'unknown';
let permissionMode = after('--permission-mode') ?? 'default';
let model = after('--model') ?? 'default';
let effort = after('--effort') ?? 'unset';

const out = (message) => process.stdout.write(JSON.stringify(message) + '\n');

// A Profile's config dir holding this file has no login. Without a config dir, Claude Code is
// logged in.
const loggedOutMarker = process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, 'fake-logged-out')
    : null;
const loggedIn = () => loggedOutMarker === null || !fs.existsSync(loggedOutMarker);

// `claude auth status --json`: exits with an error when there is no login, as Claude Code does.
if (args[0] === 'auth' && args[1] === 'status') {
    const status = loggedIn()
        ? {
              loggedIn: true,
              authMethod: 'claude.ai',
              email: 'fake@example.test',
              subscriptionType: 'max',
              loginExpiresAt: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
          }
        : { loggedIn: false, authMethod: 'none', apiProvider: 'firstParty' };

    process.stdout.write(JSON.stringify(status, null, 2) + '\n');
    process.exit(status.loggedIn ? 0 : 1);
}

// `claude auth login` without a terminal: names the login page as a terminal hyperlink, then
// takes a pasted code. "good-code" logs in.
if (args[0] === 'auth' && args[1] === 'login') {
    const url = 'https://claude.test/oauth/authorize?state=fake';

    process.stdout.write('Opening browser to sign in…\n');
    process.stdout.write(`If the browser didn't open, visit:\n\x1b]8;;${url}\x07${url}\x1b]8;;\x07\n`);
    process.stdout.write('Paste code here if prompted > ');

    readline.createInterface({ input: process.stdin }).on('line', (code) => {
        if (code.trim() === 'good-code') {
            fs.rmSync(loggedOutMarker, { force: true });
            process.stdout.write('Login successful.\n');
            process.exit(0);
        }

        process.stderr.write("Couldn't log in: Invalid code\n");
        process.exit(1);
    });
}

const assistant = (content) =>
    out({
        type: 'assistant',
        message: { role: 'assistant', content: [content] },
        parent_tool_use_id: null,
        session_id: sessionId,
    });
// Like Claude Code, the cost a result reports is the process's running total.
let totalCost = 0;
const result = (subtype = 'success', isError = subtype !== 'success') =>
    out({
        type: 'result',
        subtype,
        is_error: isError,
        duration_ms: 1,
        total_cost_usd: (totalCost += 0.5),
        session_id: sessionId,
        errors: [],
    });

// A window's reset stays put while it runs, so it is fixed once: reckoned afresh for each message, a
// second ticking over between two turns would read as a new window.
const fiveHourResets = Math.floor(Date.now() / 1000) + 3600;
const sevenDayResets = Math.floor(Date.now() / 1000) + 3 * 86400;

const usage = (status, fiveHour, isUsingOverage = false) =>
    out({
        type: 'rate_limit_event',
        rate_limit_info: {
            status,
            resetsAt: fiveHourResets,
            rateLimitType: 'five_hour',
            isUsingOverage,
            unifiedWindows: {
                five_hour: { utilization: fiveHour, resetsAt: fiveHourResets, status },
                seven_day: { utilization: 0.1, resetsAt: sevenDayResets, status: 'allowed' },
            },
        },
        session_id: sessionId,
    });

// The patch of one change between `before` and `after`, with three lines around it, as Claude Code
// reports it. Enough for the fake's own edits, which each change one stretch of a file.
const structuredPatch = (before, after) => {
    const split = (contents) => contents.replace(/\n$/, '').split('\n');
    const [old, now] = [split(before), split(after)];
    let start = 0;
    while (start < old.length && start < now.length && old[start] === now[start]) start++;
    let end = 0;
    while (end < old.length - start && end < now.length - start && old.at(-1 - end) === now.at(-1 - end)) end++;

    if (start === old.length && start === now.length) return [];

    const from = Math.max(0, start - 3);
    const oldTo = Math.min(old.length, old.length - end + 3);
    const newTo = Math.min(now.length, now.length - end + 3);
    const lines = [
        ...old.slice(from, start).map((line) => ` ${line}`),
        ...old.slice(start, old.length - end).map((line) => `-${line}`),
        ...now.slice(start, now.length - end).map((line) => `+${line}`),
        ...old.slice(old.length - end, oldTo).map((line) => ` ${line}`),
    ];

    return [{ oldStart: from + 1, oldLines: oldTo - from, newStart: from + 1, newLines: newTo - from, lines }];
};

// Uses Edit or Write on a file in the working directory, reporting it the way Claude Code does.
const fileTool = (name, input) => {
    const toolUseId = `toolu_${++calls}`;
    const filePath = path.resolve(input.file_path);
    const originalFile = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
    let toolUseResult;
    let content;

    if (name === 'Write') {
        fs.writeFileSync(filePath, input.content);
        toolUseResult = {
            type: originalFile === null ? 'create' : 'update',
            filePath,
            content: input.content,
            structuredPatch: originalFile === null ? [] : structuredPatch(originalFile, input.content),
            originalFile,
            userModified: false,
        };
        content =
            originalFile === null
                ? `File created successfully at: ${filePath}`
                : `The file ${filePath} has been updated successfully.`;
    } else {
        const after = originalFile.replace(input.old_string, input.new_string);
        fs.writeFileSync(filePath, after);
        toolUseResult = {
            filePath,
            oldString: input.old_string,
            newString: input.new_string,
            originalFile,
            structuredPatch: structuredPatch(originalFile, after),
            userModified: false,
            replaceAll: false,
        };
        content = `The file ${filePath} has been updated successfully.`;
    }

    assistant({ type: 'tool_use', id: toolUseId, name, input });
    out({
        type: 'user',
        message: { role: 'user', content: [{ tool_use_id: toolUseId, type: 'tool_result', content }] },
        parent_tool_use_id: null,
        session_id: sessionId,
        tool_use_result: toolUseResult,
    });
};

let fiveHour = 0.45;
let waiting = null;
let calls = 0;

const conversation = args[0] === 'auth' ? null : readline.createInterface({ input: process.stdin });

conversation?.on('line', (line) => {
    const message = JSON.parse(line);

    if (message.type === 'control_request') {
        const { subtype } = message.request;
        let response = {};

        if (subtype === 'initialize') {
            response = {
                commands: [
                    { name: 'loom:grilling', description: 'Grill the user about a plan.' },
                    // Each Profile has Skills of its own: this one names the config dir it came from.
                    { name: 'profile', description: process.env.CLAUDE_CONFIG_DIR ?? 'inherited' },
                ],
                models: [
                    {
                        value: 'default',
                        displayName: 'Default',
                        supportsEffort: true,
                        supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
                    },
                    {
                        value: 'opus',
                        displayName: 'Opus',
                        supportsEffort: true,
                        supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
                    },
                    {
                        value: 'sonnet',
                        displayName: 'Sonnet',
                        supportsEffort: true,
                        supportedEffortLevels: ['low', 'medium', 'high', 'max'],
                    },
                    { value: 'haiku', displayName: 'Haiku', supportsThinkingOff: true },
                ],
                claude_code_version: 'fake',
            };
        } else if (subtype === 'set_permission_mode') {
            permissionMode = message.request.mode;
            response = { mode: permissionMode };
        } else if (subtype === 'get_usage') {
            const inHours = (hours) => new Date(Date.now() + hours * 3600 * 1000).toISOString();
            response = {
                rate_limits_available: true,
                rate_limits: {
                    five_hour: { utilization: 42, resets_at: inHours(2) },
                    seven_day: { utilization: 7, resets_at: inHours(72) },
                    model_scoped: [],
                },
            };
        } else if (subtype === 'set_model') {
            model = message.request.model ?? 'default';
        } else if (subtype === 'apply_flag_settings') {
            effort = message.request.settings.effortLevel ?? effort;
        } else if (subtype === 'interrupt') {
            response = { still_queued: [] };
        }

        out({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response } });

        if (subtype === 'set_permission_mode') {
            out({ type: 'system', subtype: 'status', status: null, permissionMode, session_id: sessionId });
        }

        if (subtype === 'interrupt') {
            if (waiting) {
                out({ type: 'control_cancel_request', request_id: waiting.requestId });
                waiting = null;
            }

            out({
                type: 'user',
                message: { role: 'user', content: '[Request interrupted by user]' },
                parent_tool_use_id: null,
            });
            result('error_during_execution');
        }

        return;
    }

    if (message.type === 'control_response' && waiting && message.response.request_id === waiting.requestId) {
        const answer = message.response.response;
        const { toolUseId } = waiting;
        waiting = null;

        if (answer.behavior === 'allow') {
            const content = answer.updatedInput.answers
                ? `answers: ${JSON.stringify(answer.updatedInput.answers)}`
                : 'File created.';
            out({
                type: 'user',
                message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content }] },
                parent_tool_use_id: null,
            });
            assistant({ type: 'text', text: 'done' });
        } else {
            out({
                type: 'user',
                message: {
                    role: 'user',
                    content: [{ type: 'tool_result', tool_use_id: toolUseId, content: answer.message, is_error: true }],
                },
                parent_tool_use_id: null,
            });
            assistant({ type: 'text', text: 'denied' });
        }

        return result();
    }

    if (message.type !== 'user') {
        return;
    }

    const text = message.message.content;

    out({
        type: 'system',
        subtype: 'init',
        session_id: sessionId,
        model: 'fake',
        permissionMode,
        claude_code_version: 'fake',
    });
    out({ ...message, isReplay: true });

    // As Claude Code 2.1.336 answers a turn when Anthropic refuses the login.
    if (!loggedIn()) {
        out({
            type: 'assistant',
            message: { role: 'assistant', content: [{ type: 'text', text: 'Not logged in · Please run /login' }] },
            parent_tool_use_id: null,
            session_id: sessionId,
            error: 'authentication_failed',
        });
        return result('success', true);
    }

    // Drafting a Commit's message: a one-off call, which repeats what it was asked so tests can see it.
    if (text.startsWith('Write the commit message')) {
        assistant({
            type: 'text',
            text: `Drafted by ${model}${args.includes('--no-session-persistence') ? ', kept nowhere' : ''}\n\n${text}`,
        });
        return result();
    }

    if (text.includes('crash now')) {
        process.stderr.write('simulated crash\n');
        process.exit(3);
    }

    if (text.includes('hang forever')) {
        return;
    }

    if (text.includes('hit the limit')) {
        usage('rejected', 1);
        assistant({ type: 'text', text: "You've hit your limit" });
        return result('success_but_limited');
    }

    if (text.includes('report usage')) {
        usage('allowed', (fiveHour += 0.05));
    }

    if (text.includes('spend credits')) {
        usage('rejected', 1, true);
    }

    if (text.includes('which profile')) {
        assistant({ type: 'text', text: `config ${process.env.CLAUDE_CONFIG_DIR ?? 'inherited'}` });
        return result();
    }

    if (text.includes('which token')) {
        assistant({ type: 'text', text: `token ${process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? 'none'}` });
        return result();
    }

    if (text.includes('which mcp')) {
        const config = JSON.parse(fs.readFileSync(after('--mcp-config'), 'utf8'));
        assistant({ type: 'text', text: `mcp ${config.mcpServers.loom.url}` });
        return result();
    }

    if (text.includes('write the notes')) {
        fileTool('Write', { file_path: 'notes.txt', content: 'first\nsecond\nthird\n' });
    }

    if (text.includes('edit the notes')) {
        fileTool('Edit', { file_path: 'notes.txt', old_string: 'second', new_string: 'SECOND', replace_all: false });
    }

    if (text.includes('change the ending')) {
        fileTool('Edit', { file_path: 'notes.txt', old_string: 'third', new_string: 'THIRD', replace_all: false });
    }

    if (text.includes('write a giant file')) {
        const content = Array.from({ length: 20_000 }, (_, line) => `line ${line + 1} `.padEnd(63, '.') + '\n').join(
            '',
        );
        fileTool('Write', { file_path: 'giant.txt', content });
    }

    if (text.includes('write a huge file')) {
        const content = Array.from({ length: 6000 }, (_, line) => `line ${line + 1}\n`).join('');
        fileTool('Write', { file_path: 'huge.txt', content });
    }

    if (text.includes('which tools are denied')) {
        assistant({ type: 'text', text: `denied ${after('--disallowedTools') ?? ''} in ${process.cwd()}` });
        return result();
    }

    if (text.includes('which model')) {
        assistant({ type: 'text', text: `running ${model} at ${effort}` });
        return result();
    }

    if (text.includes('which permission mode')) {
        assistant({ type: 'text', text: `in ${permissionMode} mode` });
        return result();
    }

    if (text.includes('needs permission') || text.includes('ask me')) {
        const toolUseId = `toolu_${++calls}`;
        const question = text.includes('ask me');
        const name = question ? 'AskUserQuestion' : 'Write';
        const input = question
            ? {
                  questions: [
                      {
                          question: 'Which color?',
                          header: 'Color',
                          multiSelect: false,
                          options: [
                              { label: 'Red', description: '' },
                              { label: 'Blue', description: '' },
                          ],
                      },
                  ],
              }
            : { file_path: 'hello.txt', content: 'hi' };

        assistant({ type: 'tool_use', id: toolUseId, name, input });
        waiting = { requestId: `request_${calls}`, toolUseId };

        return out({
            type: 'control_request',
            request_id: waiting.requestId,
            request: {
                subtype: 'can_use_tool',
                tool_name: name,
                input,
                description: question ? undefined : 'hello.txt',
                permission_suggestions: question
                    ? []
                    : [{ type: 'setMode', mode: 'acceptEdits', destination: 'localSettings' }],
                tool_use_id: toolUseId,
            },
        });
    }

    out({
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'echo: ' } },
        parent_tool_use_id: null,
    });
    assistant({ type: 'text', text: `echo: ${text}` });
    result();
});
