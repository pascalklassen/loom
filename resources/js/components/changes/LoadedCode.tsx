import { preloadHighlighter } from '@pierre/diffs';
import { File } from '@pierre/diffs/react';
import { theme } from '@/components/changes/LoadedPatchDiff';
import type { CommandLanguage } from '@/lib/tools';

/** Settles once the highlighter can paint a command: until then `File` paints nothing, so the
 * plain command stays on screen. A highlighter that fails to load leaves `File` to try on its own. */
export const ready = preloadHighlighter({
    themes: [theme.light, theme.dark],
    langs: ['bash', 'powershell'],
}).catch(() => undefined);

/** Imported lazily, like `LoadedPatchDiff`, so the highlighter loads when code is first shown. */
export default function LoadedCode({ code, language }: { code: string; language: CommandLanguage }) {
    return (
        <File
            file={{ name: language === 'powershell' ? 'command.ps1' : 'command.sh', contents: code, lang: language }}
            options={{
                themeType: 'system',
                theme,
                disableFileHeader: true,
                disableLineNumbers: true,
                overflow: 'scroll',
            }}
        />
    );
}
