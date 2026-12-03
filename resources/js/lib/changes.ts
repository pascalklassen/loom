import type { ChangedFile } from '../types/index.ts';

/**
 * How a Change is laid out in the Changes sheet. Pure, so it is checked on Node's runner.
 */

const lockfiles = new Set([
    'Cargo.lock',
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    'bun.lock',
    'composer.lock',
    'Gemfile.lock',
    'poetry.lock',
    'go.sum',
]);

/** Above this many changed lines a file's diff would bury the rest of the Change. */
const largeDiffLines = 1000;

function fileName(path: string): string {
    return path.slice(path.lastIndexOf('/') + 1);
}

/** Whether a file's diff starts collapsed behind "Show changes": lockfiles, and very large diffs. */
export function startsCollapsed(file: ChangedFile): boolean {
    return lockfiles.has(fileName(file.path)) || file.added + file.removed > largeDiffLines;
}
