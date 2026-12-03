import { ChevronRight, CircleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ContentsDiff, DiffStyleToggle, LineCounts, PatchDiff } from '@/components/changes/PatchDiff';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { startsCollapsed } from '@/lib/changes';
import { plural } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { ChangedFile, GitChange, GitChangeFile, SessionChange, SessionChangeFile } from '@/types';

export type ChangesSheetProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    /** The sub-resource that serves the Change: a Ticket's or an Effort's patch, or a Session's files' contents. */
    url: string;
    /** The file to open the sheet scrolled to. */
    file?: string | null;
    /** Changes whenever the page heard that the Change may have changed, so the open sheet reloads. */
    reloadKey?: unknown;
};

const statusLabels: Record<ChangedFile['status'], string> = {
    added: 'Added',
    modified: 'Modified',
    deleted: 'Deleted',
    renamed: 'Renamed',
    binary: 'Binary',
};

const statusTones: Record<ChangedFile['status'], string> = {
    added: 'text-emerald-700 dark:text-emerald-400',
    modified: 'text-muted-foreground',
    deleted: 'text-red-700 dark:text-red-400',
    renamed: 'text-sky-700 dark:text-sky-400',
    binary: 'text-muted-foreground',
};

function anchorOf(path: string): string {
    return `change-file-${encodeURIComponent(path)}`;
}

/** What a file's diff is drawn from: its part of git's patch, or what it held before and after. */
type FileSource = { patch: string } | { before: string; after: string };

function sourceOf(file: GitChangeFile | SessionChangeFile): FileSource {
    return 'patch' in file ? { patch: file.patch } : { before: file.before ?? '', after: file.after ?? '' };
}

function hasChangedLines(source: FileSource): boolean {
    return 'patch' in source ? source.patch.includes('\n@@') : source.before !== source.after;
}

function useChange(url: string, open: boolean, reloadKey: unknown) {
    const [loaded, setLoaded] = useState<{ url: string; change: GitChange | SessionChange } | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!open) {
            return;
        }

        const controller = new AbortController();
        fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }
                return response.json() as Promise<GitChange | SessionChange>;
            })
            .then((change) => {
                setLoaded({ url, change });
                setFailed(false);
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setFailed(true);
                }
            });

        return () => controller.abort();
    }, [url, open, reloadKey]);

    // Another Session's Change is never shown while this one loads.
    return { change: loaded?.url === url ? loaded.change : null, failed };
}

function FileNote({ children }: { children: string }) {
    return <p className="px-4 py-3 text-xs text-muted-foreground">{children}</p>;
}

function FileDiff({ file, source }: { file: ChangedFile; source: FileSource }) {
    const [shown, setShown] = useState(() => !startsCollapsed(file));

    if (file.too_large) {
        return <FileNote>This file is too large for Loom to show.</FileNote>;
    }
    if (file.status === 'binary') {
        return <FileNote>Binary file: its contents aren’t shown.</FileNote>;
    }
    if (!hasChangedLines(source)) {
        return <FileNote>{file.status === 'renamed' ? 'Renamed without changes.' : 'No changed lines.'}</FileNote>;
    }
    if (!shown) {
        return (
            <div className="flex items-center gap-3 px-4 py-3 text-xs text-muted-foreground">
                <Button variant="outline" size="xs" onClick={() => setShown(true)}>
                    Show changes
                </Button>
                {plural(file.added + file.removed, 'changed line')}
            </div>
        );
    }

    const frame = 'max-h-none rounded-none border-0';

    return 'patch' in source ? (
        <PatchDiff patch={source.patch} className={frame} />
    ) : (
        <ContentsDiff path={file.path} before={source.before} after={source.after} className={frame} />
    );
}

function FileSection({
    file,
    source,
    open,
    onToggle,
}: {
    file: ChangedFile;
    source: FileSource;
    open: boolean;
    onToggle: () => void;
}) {
    return (
        <section id={anchorOf(file.path)} aria-label={file.path} className="border-b">
            <h3 className="sticky top-0 z-10 flex min-h-9 items-center gap-2 border-b bg-popover px-2 py-1 text-xs">
                <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-expanded={open}
                    aria-label={open ? `Collapse ${file.path}` : `Expand ${file.path}`}
                    onClick={onToggle}
                >
                    <ChevronRight className={cn('transition-transform', open && 'rotate-90')} />
                </Button>
                <span className="min-w-0 flex-1 truncate font-mono" title={file.path}>
                    {file.old_path !== null && <span className="text-muted-foreground">{file.old_path} → </span>}
                    {file.path}
                </span>
                <span className={cn('shrink-0', statusTones[file.status])}>{statusLabels[file.status]}</span>
                <LineCounts added={file.added} removed={file.removed} />
            </h3>
            {open && <FileDiff file={file} source={source} />}
        </section>
    );
}

/** One wide sheet over the page showing a whole Change, file by file. Read-only. */
export function ChangesSheet({ open, onOpenChange, title, url, file, reloadKey }: ChangesSheetProps) {
    const { change, failed } = useChange(url, open, reloadKey);
    const sources = useMemo(
        () => (change === null ? [] : (change.files as (GitChangeFile | SessionChangeFile)[]).map(sourceOf)),
        [change],
    );
    const [closed, setClosed] = useState<Set<string>>(new Set());
    const scrolledTo = useRef<string | null>(null);

    const jumpTo = (path: string) => {
        setClosed((current) => {
            const next = new Set(current);
            next.delete(path);
            return next;
        });
        document.getElementById(anchorOf(path))?.scrollIntoView({ block: 'start' });
    };

    // Opening on a file scrolls to it once, when it is there to scroll to.
    useEffect(() => {
        if (!open) {
            scrolledTo.current = null;
            return;
        }
        if (change === null || !file || scrolledTo.current === file) {
            return;
        }
        if (change.files.some((candidate) => candidate.path === file)) {
            scrolledTo.current = file;
            document.getElementById(anchorOf(file))?.scrollIntoView({ block: 'start' });
        }
    }, [open, change, file]);

    const added = change?.files.reduce((sum, changed) => sum + changed.added, 0) ?? 0;
    const removed = change?.files.reduce((sum, changed) => sum + changed.removed, 0) ?? 0;

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent className="w-full gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[min(96vw,90rem)]">
                <SheetHeader className="flex-row flex-wrap items-center gap-x-4 gap-y-1 border-b py-3 pr-12">
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <SheetTitle className="truncate">{title}</SheetTitle>
                        <SheetDescription className="flex items-center gap-2 text-xs">
                            {change === null ? (
                                'Changes'
                            ) : (
                                <>
                                    {plural(change.files.length, 'file')}
                                    <LineCounts added={added} removed={removed} />
                                </>
                            )}
                        </SheetDescription>
                    </div>
                    <div className="ml-auto">
                        <DiffStyleToggle />
                    </div>
                </SheetHeader>

                {failed && (
                    <p
                        role="alert"
                        className="flex items-center gap-2 border-b bg-destructive/5 px-4 py-2 text-xs text-destructive"
                    >
                        <CircleAlert aria-hidden="true" className="size-3.5" />
                        Loom couldn’t load the Changes.
                    </p>
                )}

                {change === null ? (
                    !failed && (
                        <div className="flex items-center gap-2 p-4 text-xs text-muted-foreground">
                            <Spinner className="size-3.5" />
                            Loading…
                        </div>
                    )
                ) : change.files.length === 0 ? (
                    <p className="p-4 text-sm text-muted-foreground">Nothing has changed yet.</p>
                ) : (
                    <div className="flex min-h-0 flex-1">
                        <nav
                            aria-label="Changed files"
                            className="hidden w-72 shrink-0 overflow-y-auto border-r py-1 md:block"
                        >
                            <ul>
                                {change.files.map((changed) => (
                                    <li key={changed.path}>
                                        <button
                                            type="button"
                                            onClick={() => jumpTo(changed.path)}
                                            className="flex w-full items-center gap-2 px-3 py-1 text-left text-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                                            title={`${changed.path} · ${statusLabels[changed.status]}`}
                                        >
                                            <span className="min-w-0 flex-1 truncate font-mono">{changed.path}</span>
                                            <span className={cn('sr-only', statusTones[changed.status])}>
                                                {statusLabels[changed.status]}
                                            </span>
                                            <span
                                                aria-hidden="true"
                                                className={cn('w-3 shrink-0 text-center', statusTones[changed.status])}
                                            >
                                                {statusLabels[changed.status][0]}
                                            </span>
                                            <LineCounts added={changed.added} removed={changed.removed} />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                        <div className="min-w-0 flex-1 overflow-y-auto">
                            {change.files.map((changed, index) => (
                                <FileSection
                                    key={changed.path}
                                    file={changed}
                                    source={sources[index] ?? { patch: '' }}
                                    open={!closed.has(changed.path)}
                                    onToggle={() =>
                                        setClosed((current) => {
                                            const next = new Set(current);
                                            if (!next.delete(changed.path)) {
                                                next.add(changed.path);
                                            }
                                            return next;
                                        })
                                    }
                                />
                            ))}
                        </div>
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}
