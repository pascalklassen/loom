import { lazy, Suspense, useMemo, useState } from 'react';
import { AnsiText } from '@/components/AnsiText';
import { DiffStyleToggle, PatchDiff } from '@/components/changes/PatchDiff';
import { Button } from '@/components/ui/button';
import { parseAnsi, takeChars, visibleLength } from '@/lib/ansi';
import { patchText } from '@/lib/patch';
import { prettyJson, toolInputView } from '@/lib/tools';
import type { CommandLanguage } from '@/lib/tools';
import { cn } from '@/lib/utils';
import type { Patch } from '@/types';

const previewChars = 20_000;

const LoadedCode = lazy(async () => {
    const module = await import('@/components/changes/LoadedCode');
    await module.ready;

    return module;
});

/** Monospace output that scrolls sideways rather than wrapping, and holds back the tail of very long text. */
export function CodeBlock({
    text,
    tone = 'plain',
    ansi = false,
    className,
}: {
    text: string;
    tone?: 'plain' | 'error';
    /** Show the text's terminal colours as colours. */
    ansi?: boolean;
    className?: string;
}) {
    const [showAll, setShowAll] = useState(false);
    const segments = useMemo(() => (ansi ? parseAnsi(text) : [{ text, style: {} }]), [ansi, text]);
    const length = visibleLength(segments);
    const long = length > previewChars;
    const shown = long && !showAll ? takeChars(segments, previewChars) : segments;

    return (
        <div className="flex min-w-0 flex-col items-start gap-1.5">
            <pre
                tabIndex={0}
                className={cn(
                    'max-h-80 w-full overflow-auto rounded-md border bg-muted/40 p-2.5 font-mono text-xs leading-relaxed whitespace-pre outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                    tone === 'error' && 'border-destructive/40 text-destructive',
                    className,
                )}
            >
                <AnsiText segments={shown} />
                {long && !showAll && '\n…'}
            </pre>
            {long && !showAll && (
                <Button variant="ghost" size="xs" onClick={() => setShowAll(true)}>
                    Show all {length.toLocaleString('en')} characters
                </Button>
            )}
        </div>
    );
}

/** A shell or PowerShell command, highlighted once the highlighter has loaded and plain until then. */
function CommandCode({ command, language }: { command: string; language: CommandLanguage }) {
    const plain = <CodeBlock text={command} />;

    // A command too long to show whole keeps the plain block and its "Show all".
    if (command.length > previewChars) {
        return plain;
    }

    return (
        <Suspense fallback={plain}>
            <div className="max-h-80 min-w-0 overflow-auto rounded-md border text-xs">
                <LoadedCode code={command} language={language} />
            </div>
        </Suspense>
    );
}

function DetailLabel({ children }: { children: string }) {
    return <div className="text-[0.6875rem] font-medium text-muted-foreground">{children}</div>;
}

function DiffLines({ text, sign }: { text: string; sign: '-' | '+' }) {
    const tone =
        sign === '-'
            ? 'bg-red-500/10 text-red-800 dark:text-red-300'
            : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300';

    return (
        <>
            {text.split('\n').map((line, index) => (
                // Lines never reorder, so the index is a stable key.
                <span key={index} className={cn('block min-w-max px-2.5', tone)}>
                    <span aria-hidden="true" className="mr-2 opacity-60 select-none">
                        {sign}
                    </span>
                    {line}
                </span>
            ))}
        </>
    );
}

/** What a tool was asked to do: the command, the edit, the file, or the raw input. An edit that
 * Claude Code reported a patch for shows that patch; one recorded before Loom kept patches shows the
 * old and new text it was asked for. */
export function ToolInput({ name, input, patch = null }: { name: string; input: unknown; patch?: Patch | null }) {
    if (patch !== null) {
        return (
            <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex min-w-0 items-center gap-2">
                    <p className="min-w-0 flex-1 font-mono text-xs break-all text-muted-foreground">{patch.path}</p>
                    <DiffStyleToggle />
                </div>
                <PatchDiff patch={patchText(patch)} />
            </div>
        );
    }

    const view = toolInputView(name, input);

    if (view === null) {
        return <CodeBlock text={prettyJson(input)} />;
    }

    switch (view.type) {
        case 'command':
            return (
                <div className="flex min-w-0 flex-col gap-1.5">
                    {view.description && <p className="text-xs text-muted-foreground">{view.description}</p>}
                    <CommandCode command={view.command} language={view.language} />
                </div>
            );
        case 'edit':
            return (
                <div className="flex min-w-0 flex-col gap-1.5">
                    <p className="font-mono text-xs break-all text-muted-foreground">{view.path}</p>
                    <pre
                        tabIndex={0}
                        className="max-h-80 overflow-auto rounded-md border py-1.5 font-mono text-xs leading-relaxed whitespace-pre outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                        <DiffLines text={view.before} sign="-" />
                        <DiffLines text={view.after} sign="+" />
                    </pre>
                </div>
            );
        case 'write':
            return (
                <div className="flex min-w-0 flex-col gap-1.5">
                    <p className="font-mono text-xs break-all text-muted-foreground">{view.path}</p>
                    <CodeBlock text={view.content} />
                </div>
            );
        case 'prompt':
            return <p className="text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{view.prompt}</p>;
    }
}

export function ToolOutput({ content, isError, ansi }: { content: string; isError: boolean; ansi: boolean }) {
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <DetailLabel>{isError ? 'Error' : 'Result'}</DetailLabel>
            {content.trim() === '' ? (
                <p className="text-xs text-muted-foreground">No output.</p>
            ) : (
                <CodeBlock text={content} tone={isError ? 'error' : 'plain'} ansi={ansi} />
            )}
        </div>
    );
}

export { DetailLabel };
