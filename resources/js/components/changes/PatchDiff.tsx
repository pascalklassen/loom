import { lazy, Suspense, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useDiffStyle } from '@/hooks/use-diff-style';
import { cn } from '@/lib/utils';

const LoadedPatchDiff = lazy(() => import('@/components/changes/LoadedPatchDiff'));
const LoadedContentsDiff = lazy(() => import('@/components/changes/LoadedContentsDiff'));

function DiffFrame({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <div className={cn('max-h-96 min-w-0 overflow-auto rounded-md border', className)}>
            <Suspense
                fallback={
                    <div className="flex items-center gap-2 p-2.5 text-xs text-muted-foreground">
                        <Spinner className="size-3.5" />
                        Loading…
                    </div>
                }
            >
                {children}
            </Suspense>
        </div>
    );
}

/** A patch as a highlighted diff, unified or split as the user last chose. Read-only. */
export function PatchDiff({ patch, className }: { patch: string; className?: string }) {
    const [diffStyle] = useDiffStyle();

    return (
        <DiffFrame className={className}>
            <LoadedPatchDiff patch={patch} diffStyle={diffStyle} />
        </DiffFrame>
    );
}

/** A file's contents before and after, as a highlighted diff like `PatchDiff`. Read-only. */
export function ContentsDiff({
    path,
    before,
    after,
    className,
}: {
    path: string;
    before: string;
    after: string;
    className?: string;
}) {
    const [diffStyle] = useDiffStyle();

    return (
        <DiffFrame className={className}>
            <LoadedContentsDiff path={path} before={before} after={after} diffStyle={diffStyle} />
        </DiffFrame>
    );
}

/** Switches every diff in Loom between unified and split. */
export function DiffStyleToggle() {
    const [diffStyle, setDiffStyle] = useDiffStyle();

    return (
        <div role="group" aria-label="Layout of Changes" className="flex items-center gap-0.5">
            {(['unified', 'split'] as const).map((style) => (
                <Button
                    key={style}
                    variant={diffStyle === style ? 'secondary' : 'ghost'}
                    size="xs"
                    aria-pressed={diffStyle === style}
                    onClick={() => setDiffStyle(style)}
                >
                    {style === 'unified' ? 'Unified' : 'Split'}
                </Button>
            ))}
        </div>
    );
}

/** `+x −y`: the lines a change adds and removes. */
export function LineCounts({ added, removed, className }: { added: number; removed: number; className?: string }) {
    return (
        <span
            className={cn('shrink-0 font-mono tabular-nums', className)}
            aria-label={`${added} added, ${removed} removed`}
        >
            <span className="text-emerald-700 dark:text-emerald-400">+{added}</span>{' '}
            <span className="text-red-700 dark:text-red-400">−{removed}</span>
        </span>
    );
}
