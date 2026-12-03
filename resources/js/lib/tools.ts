/**
 * How a tool call reads in the Transcript: a display name and a one-line summary of its input.
 * Pure, so the Transcript rows and the permission cards agree.
 */

function record(input: unknown): Record<string, unknown> {
    return typeof input === 'object' && input !== null && !Array.isArray(input)
        ? (input as Record<string, unknown>)
        : {};
}

function string(value: unknown): string | null {
    return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function firstLine(value: string): string {
    const trimmed = value.trim();
    const end = trimmed.indexOf('\n');
    return end === -1 ? trimmed : `${trimmed.slice(0, end)} …`;
}

/** `mcp__github__create_issue` reads as "github: create_issue"; built-in tools keep their name. */
export function toolDisplayName(name: string): string {
    const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
    return mcp ? `${mcp[1]}: ${mcp[2]}` : name;
}

/** Tools whose work is a sub-agent's: their nested items are shown under them. */
export function isSubAgentTool(name: string): boolean {
    return name === 'Task' || name === 'Agent';
}

/** Tools that run a command in a shell: their output may carry terminal colours. */
export function isTerminalTool(name: string): boolean {
    return name === 'Bash' || name === 'PowerShell';
}

const summaryKeys = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'skill'];

export function summarizeToolInput(name: string, input: unknown): string {
    const fields = record(input);

    switch (name) {
        case 'Bash':
        case 'PowerShell':
            return firstLine(string(fields.command) ?? '');
        case 'Read':
        case 'Write':
        case 'Edit':
        case 'MultiEdit':
            return string(fields.file_path) ?? '';
        case 'NotebookEdit':
            return string(fields.notebook_path) ?? '';
        case 'Glob':
        case 'Grep': {
            const pattern = string(fields.pattern) ?? '';
            const where = string(fields.path) ?? string(fields.glob);
            return where ? `${pattern} in ${where}` : pattern;
        }
        case 'WebFetch':
            return string(fields.url) ?? '';
        case 'WebSearch':
        case 'ToolSearch':
            return string(fields.query) ?? '';
        case 'Task':
        case 'Agent': {
            const description = string(fields.description) ?? firstLine(string(fields.prompt) ?? '');
            const agent = string(fields.subagent_type);
            return agent ? `${description} (${agent})` : description;
        }
        case 'Skill': {
            const skill = string(fields.skill) ?? '';
            const args = string(fields.args);
            return args ? `${skill} ${firstLine(args)}` : skill;
        }
        case 'TodoWrite':
            return Array.isArray(fields.todos) ? `${fields.todos.length} to-dos` : '';
        default:
            break;
    }

    for (const key of summaryKeys) {
        const value = string(fields[key]);
        if (value !== null) {
            return firstLine(value);
        }
    }

    for (const value of Object.values(fields)) {
        const text = string(value);
        if (text !== null) {
            return firstLine(text);
        }
    }

    if (input === null || input === undefined || Object.keys(fields).length === 0) {
        return typeof input === 'string' ? firstLine(input) : '';
    }

    return JSON.stringify(input).slice(0, 160);
}

export function prettyJson(value: unknown): string {
    if (typeof value === 'string') {
        return value;
    }

    try {
        return JSON.stringify(value, null, 2) ?? '';
    } catch {
        return String(value);
    }
}

/** The language a terminal tool's command is highlighted as. */
export type CommandLanguage = 'bash' | 'powershell';

/** The parts of a tool input worth showing as more than raw JSON, or null to show the JSON. */
export type ToolInputView =
    | { type: 'command'; command: string; description: string | null; language: CommandLanguage }
    | { type: 'edit'; path: string; before: string; after: string }
    | { type: 'write'; path: string; content: string }
    | { type: 'prompt'; prompt: string };

export function toolInputView(name: string, input: unknown): ToolInputView | null {
    const fields = record(input);

    if (isTerminalTool(name) && string(fields.command) !== null) {
        return {
            type: 'command',
            command: String(fields.command),
            description: string(fields.description),
            language: name === 'PowerShell' ? 'powershell' : 'bash',
        };
    }

    if (name === 'Edit' && typeof fields.old_string === 'string' && typeof fields.new_string === 'string') {
        return {
            type: 'edit',
            path: string(fields.file_path) ?? '',
            before: fields.old_string,
            after: fields.new_string,
        };
    }

    if (name === 'Write' && typeof fields.content === 'string') {
        return { type: 'write', path: string(fields.file_path) ?? '', content: fields.content };
    }

    if (isSubAgentTool(name) && string(fields.prompt) !== null) {
        return { type: 'prompt', prompt: String(fields.prompt) };
    }

    return null;
}
