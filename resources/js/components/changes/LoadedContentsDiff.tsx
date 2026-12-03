import { MultiFileDiff } from '@pierre/diffs/react';
import { theme } from '@/components/changes/LoadedPatchDiff';
import type { DiffStyle } from '@/hooks/use-diff-style';

/** Imported lazily, like `LoadedPatchDiff`, so `@pierre/diffs` and its highlighter load when a diff is first shown. */
export default function LoadedContentsDiff({
    path,
    before,
    after,
    diffStyle,
}: {
    path: string;
    before: string;
    after: string;
    diffStyle: DiffStyle;
}) {
    return (
        <MultiFileDiff
            oldFile={{ name: path, contents: before }}
            newFile={{ name: path, contents: after }}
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
