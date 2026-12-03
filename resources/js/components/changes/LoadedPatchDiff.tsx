import { PatchDiff } from '@pierre/diffs/react';
import type { DiffStyle } from '@/hooks/use-diff-style';

/** Loom follows the OS colour scheme, and so does all code it highlights. */
export const theme = { light: 'pierre-light', dark: 'pierre-dark' } as const;

/** Imported lazily, like `LoadedCode`, so `@pierre/diffs` and its highlighter load when a diff is first shown. */
export default function LoadedPatchDiff({ patch, diffStyle }: { patch: string; diffStyle: DiffStyle }) {
    return (
        <PatchDiff
            patch={patch}
            options={{
                diffStyle,
                themeType: 'system',
                theme,
                disableFileHeader: true,
                overflow: 'scroll',
            }}
        />
    );
}
