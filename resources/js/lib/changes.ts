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

/** Whether a file's diff starts collapsed behind "Show diff": lockfiles, and very large diffs. */
export function startsCollapsed(file: ChangedFile): boolean {
    return lockfiles.has(fileName(file.path)) || file.added + file.removed > largeDiffLines;
}

/** Each file's part of git's patch, from its `diff --git` line up to the next one, in order. */
export function filePatches(patch: string): string[] {
    const parts: string[] = [];
    let start = -1;
    let at = 0;

    while (at < patch.length) {
        if (patch.startsWith('diff --git ', at)) {
            if (start >= 0) {
                parts.push(patch.slice(start, at));
            }
            start = at;
        }
        const end = patch.indexOf('\n', at);
        at = end === -1 ? patch.length : end + 1;
    }

    if (start >= 0) {
        parts.push(patch.slice(start));
    }

    return parts;
}
