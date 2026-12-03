import type { Patch, PatchHunk } from '../types/index.ts';

/**
 * Claude Code reports a file tool's patch as hunks; `@pierre/diffs` reads patch text. Pure, so it is
 * checked on Node's runner.
 */

/** A range as a unified diff writes it, leaving out a count of one. */
function range(start: number, lines: number): string {
    return lines === 1 ? `${start}` : `${start},${lines}`;
}

function header(hunk: PatchHunk): string {
    return `@@ -${range(hunk.old_start, hunk.old_lines)} +${range(hunk.new_start, hunk.new_lines)} @@`;
}

/** Whether the patch brings the file into being, as a Write that creates it does. */
function creates(patch: Patch): boolean {
    return patch.hunks.length > 0 && patch.hunks.every((hunk) => hunk.old_start === 0 && hunk.old_lines === 0);
}

/** A patch in git's format, which `@pierre/diffs` reads names and new files from. */
export function patchText(patch: Patch): string {
    const path = patch.path.replaceAll('\\', '/');
    const lines = [`diff --git a/${path} b/${path}`];

    if (creates(patch)) {
        lines.push('new file mode 100644', '--- /dev/null');
    } else {
        lines.push(`--- a/${path}`);
    }
    lines.push(`+++ b/${path}`);

    for (const hunk of patch.hunks) {
        // `@pierre/diffs` would read "\ No newline at end of file" as a line of the file.
        lines.push(header(hunk), ...hunk.lines.filter((line) => !line.startsWith('\\')));
    }

    return `${lines.join('\n')}\n`;
}

export function patchCounts(patch: Patch): { added: number; removed: number } {
    let added = 0;
    let removed = 0;

    for (const hunk of patch.hunks) {
        for (const line of hunk.lines) {
            if (line.startsWith('+')) {
                added += 1;
            } else if (line.startsWith('-')) {
                removed += 1;
            }
        }
    }

    return { added, removed };
}
