// Stands in for Claude Code in tests: speaks the same stream-json protocol over stdin and stdout,
// with replies chosen by words in the prompt. Shapes follow a capture of the real CLI (2.1.335).
import readline from 'node:readline';

const args = process.argv.slice(2);
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const sessionId = after('--session-id') ?? after('--resume') ?? 'unknown';
let permissionMode = after('--permission-mode') ?? 'default';

const out = (message) => process.stdout.write(JSON.stringify(message) + '\n');
const assistant = (content) =>
    out({
        type: 'assistant',
        message: { role: 'assistant', content: [content] },
        parent_tool_use_id: null,
        session_id: sessionId,
    });
const result = (subtype = 'success') =>
    out({
        type: 'result',
        subtype,
        is_error: subtype !== 'success',
        duration_ms: 1,
        total_cost_usd: 0,
        session_id: sessionId,
        errors: [],
    });

let waiting = null;
let calls = 0;

readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const message = JSON.parse(line);

    if (message.type === 'control_request') {
        const { subtype } = message.request;
        let response = {};

        if (subtype === 'initialize') {
            response = {
                commands: [{ name: 'loom:grilling', description: 'Grill the user about a plan.' }],
                models: [{ value: 'default', displayName: 'Default' }],
                claude_code_version: 'fake',
            };
        } else if (subtype === 'set_permission_mode') {
            permissionMode = message.request.mode;
            response = { mode: permissionMode };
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

    if (text.includes('crash now')) {
        process.stderr.write('simulated crash\n');
        process.exit(3);
    }

    if (text.includes('hang forever')) {
        return;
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
