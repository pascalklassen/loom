import { PatchDiff } from '@pierre/diffs/react';
import type { DiffStyle } from '@/hooks/use-diff-style';

/** The only module that imports `@pierre/diffs`, so its highlighter loads when a diff is first shown. */
export default function LoadedPatchDiff({ patch, diffStyle }: { patch: string; diffStyle: DiffStyle }) {
    return (
        <PatchDiff
            patch={patch}
            options={{
                diffStyle,
                // Loom follows the OS colour scheme, and so do its diffs.
                themeType: 'system',
                theme: { light: 'pierre-light', dark: 'pierre-dark' },
                disableFileHeader: true,
                overflow: 'scroll',
            }}
        />
    );
}
