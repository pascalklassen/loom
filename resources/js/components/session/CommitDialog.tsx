import { router } from '@inertiajs/react';
import { CircleAlert, GitCommitHorizontal, RefreshCw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { requestJson } from '@/lib/http';
import { cn } from '@/lib/utils';
import type { CommitSummary, VersionControl } from '@/types';

/** One file the Commit dialog offers. */
type OfferedFile = {
    path: string;
    /** Where a renamed file was before. */
    from: string | null;
    status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted';
    /** Whether it is the Chat's own work, which starts ticked. */
    ticked: boolean;
};

/** What a Commit flashed: the new revision, or why there is none. */
type CommitOutcome = { revision: string | null; error: string | null };

type Offer = { vcs: VersionControl; branch: string | null; files: OfferedFile[] };

const statusLabels: Record<OfferedFile['status'], string> = {
    modified: 'Modified',
    added: 'Added',
    deleted: 'Deleted',
    renamed: 'Renamed',
    untracked: 'New',
    conflicted: 'Conflicted',
};

const statusTones: Record<OfferedFile['status'], string> = {
    modified: 'text-amber-600 dark:text-amber-400',
    added: 'text-emerald-600 dark:text-emerald-400',
    deleted: 'text-destructive',
    renamed: 'text-sky-600 dark:text-sky-400',
    untracked: 'text-emerald-600 dark:text-emerald-400',
    conflicted: 'text-destructive',
};

/** The Chat's Commit button, disabled with the reason when a Commit can't happen now. */
export function CommitButton({ sessionId, commit }: { sessionId: number; commit: NonNullable<CommitSummary> }) {
    const [open, setOpen] = useState(false);

    return (
        <>
            <Button
                variant="outline"
                size="sm"
                disabled={commit.refused !== null}
                title={commit.refused ?? 'Commit the Chat’s work'}
                onClick={() => setOpen(true)}
            >
                <GitCommitHorizontal data-icon="inline-start" />
                Commit
            </Button>
            {open && <CommitDialog sessionId={sessionId} onClose={() => setOpen(false)} />}
        </>
    );
}

function CommitDialog({ sessionId, onClose }: { sessionId: number; onClose: () => void }) {
    const [offer, setOffer] = useState<Offer | null>(null);
    const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
    const [message, setMessage] = useState('');
    const [drafting, setDrafting] = useState(false);
    const [push, setPush] = useState(true);
    const [committing, setCommitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const drafts = useRef(0);
    const messageId = useId();
    const pushId = useId();

    const draft = useCallback(
        async (paths: string[]) => {
            const asked = ++drafts.current;
            setDrafting(true);
            setError(null);

            const drafted = await requestJson<{ message: string }>('POST', `/sessions/${sessionId}/commit-messages`, {
                paths,
            });

            // A Redraft asked meanwhile replaces this one.
            if (asked !== drafts.current) {
                return;
            }
            setDrafting(false);

            if (drafted.ok) {
                setMessage(drafted.data.message);
            } else {
                setError(`Loom couldn’t draft a message: ${drafted.error}`);
            }
        },
        [sessionId],
    );

    useEffect(() => {
        void requestJson<Offer>('GET', `/sessions/${sessionId}/commits/create`).then((offered) => {
            if (!offered.ok) {
                setError(offered.error);
                setOffer({ vcs: 'git', branch: null, files: [] });

                return;
            }

            const chats = offered.data.files.filter((file) => file.ticked).map((file) => file.path);
            setOffer(offered.data);
            setTicked(new Set(chats));

            if (chats.length > 0) {
                void draft(chats);
            }
        });
    }, [sessionId, draft]);

    const toggle = (path: string) =>
        setTicked((current) => {
            const next = new Set(current);
            if (next.has(path)) {
                next.delete(path);
            } else {
                next.add(path);
            }

            return next;
        });

    const files = offer?.files ?? [];
    const allTicked = files.length > 0 && files.every((file) => ticked.has(file.path));
    const someTicked = files.some((file) => ticked.has(file.path));
    const paths = files.filter((file) => ticked.has(file.path)).map((file) => file.path);
    const git = offer?.vcs === 'git';

    const submit = () =>
        router.post(
            `/sessions/${sessionId}/commits`,
            { paths, message, push: git && push },
            {
                preserveScroll: true,
                onStart: () => {
                    setCommitting(true);
                    setError(null);
                },
                onFinish: () => setCommitting(false),
                onError: (errors) => setError(Object.values(errors)[0] ?? 'The commit failed.'),
                onSuccess: (page) => {
                    const outcome = page.flash.commit as CommitOutcome | undefined;

                    if (outcome?.revision === null) {
                        setError(outcome.error ?? 'The commit failed.');
                    } else {
                        onClose();
                    }
                },
            },
        );

    return (
        <Dialog open onOpenChange={(open) => !open && !committing && onClose()}>
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Commit</DialogTitle>
                    <DialogDescription>
                        {offer === null
                            ? 'Loom is reading what changed in the Project.'
                            : git
                              ? `Loom commits the ticked files on ${offer.branch ?? 'the current branch'}${push ? ' and pushes them' : ''}.`
                              : `Loom commits the ticked files to SVN${offer.branch ? `, at ${offer.branch}` : ''}.`}
                    </DialogDescription>
                </DialogHeader>

                {offer === null ? (
                    <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                        <Spinner />
                        Reading the working copy…
                    </div>
                ) : files.length === 0 ? (
                    <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                        Nothing is uncommitted in this Project.
                    </p>
                ) : (
                    <div className="grid gap-4">
                        <div className="overflow-hidden rounded-xl border">
                            <label className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                                <Checkbox
                                    checked={allTicked ? true : someTicked ? 'indeterminate' : false}
                                    onCheckedChange={() =>
                                        setTicked(allTicked ? new Set() : new Set(files.map((file) => file.path)))
                                    }
                                    aria-label="Tick every file"
                                />
                                {paths.length} of {files.length} files ticked · the Chat’s own work starts ticked
                            </label>
                            <ul className="max-h-56 divide-y overflow-y-auto">
                                {files.map((file) => (
                                    <li key={file.path}>
                                        <label className="flex items-center gap-3 px-3 py-1.5 text-sm hover:bg-muted/50">
                                            <Checkbox
                                                checked={ticked.has(file.path)}
                                                onCheckedChange={() => toggle(file.path)}
                                            />
                                            <span
                                                className="min-w-0 flex-1 truncate font-mono text-xs"
                                                title={file.path}
                                            >
                                                {file.from !== null && (
                                                    <span className="text-muted-foreground">{file.from} → </span>
                                                )}
                                                {file.path}
                                            </span>
                                            <span className={cn('shrink-0 text-xs', statusTones[file.status])}>
                                                {statusLabels[file.status]}
                                            </span>
                                        </label>
                                    </li>
                                ))}
                            </ul>
                        </div>

                        <div className="grid gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <Label htmlFor={messageId}>Message</Label>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    disabled={paths.length === 0 || drafting}
                                    onClick={() => void draft(paths)}
                                >
                                    {message === '' ? (
                                        <Sparkles data-icon="inline-start" />
                                    ) : (
                                        <RefreshCw data-icon="inline-start" />
                                    )}
                                    {message === '' ? 'Draft' : 'Redraft'}
                                </Button>
                            </div>
                            <div className="relative">
                                <Textarea
                                    id={messageId}
                                    value={message}
                                    onChange={(event) => setMessage(event.target.value)}
                                    disabled={drafting}
                                    rows={7}
                                    className="font-mono text-xs"
                                    placeholder="Tick the files, then draft a message or write your own."
                                />
                                {drafting && (
                                    <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                                        <Spinner />
                                        Drafting…
                                    </div>
                                )}
                            </div>
                        </div>

                        {git && (
                            <div className="flex items-center gap-2">
                                <Checkbox
                                    id={pushId}
                                    checked={push}
                                    onCheckedChange={(checked) => setPush(checked === true)}
                                />
                                <Label htmlFor={pushId} className="font-normal">
                                    Push after committing
                                </Label>
                            </div>
                        )}
                    </div>
                )}

                {error !== null && (
                    <Alert variant="destructive">
                        <CircleAlert />
                        <AlertTitle>That didn’t work</AlertTitle>
                        <AlertDescription className="font-mono text-xs whitespace-pre-wrap">{error}</AlertDescription>
                    </Alert>
                )}

                <DialogFooter>
                    <Button variant="outline" disabled={committing} onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        disabled={paths.length === 0 || message.trim() === '' || drafting || committing}
                        onClick={submit}
                    >
                        {committing && <Spinner data-icon="inline-start" />}
                        {git && push ? 'Commit and push' : 'Commit'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** What a Commit left unpublished, with what can be done about it: retry the push, or Pull first. */
export function UnpublishedAlert({ sessionId, commit }: { sessionId: number; commit: NonNullable<CommitSummary> }) {
    const [busy, setBusy] = useState<'push' | 'pull' | null>(null);

    if (commit.unpublished === null) {
        return null;
    }

    const visit = (what: 'push' | 'pull') =>
        router.post(
            `/sessions/${sessionId}/${what === 'push' ? 'pushes' : 'pulls'}`,
            {},
            { preserveScroll: true, onStart: () => setBusy(what), onFinish: () => setBusy(null) },
        );
    const working = commit.refused !== null;

    return (
        <Alert variant="destructive" className="mx-auto mt-3 w-[calc(100%-2rem)] max-w-3xl">
            <CircleAlert />
            <AlertTitle>
                {commit.behind
                    ? 'The remote moved ahead, so the Chat’s work isn’t published'
                    : 'The Chat’s work isn’t published'}
            </AlertTitle>
            <AlertDescription className="grid gap-2">
                <p className="font-mono text-xs whitespace-pre-wrap">{commit.unpublished}</p>
                <div className="flex flex-wrap gap-2">
                    {commit.behind && (
                        <Button size="xs" disabled={busy !== null || working} onClick={() => visit('pull')}>
                            {busy === 'pull' && <Spinner data-icon="inline-start" />}
                            Pull{commit.vcs === 'git' ? ' and push' : ''}
                        </Button>
                    )}
                    {commit.vcs === 'git' && (
                        <Button
                            size="xs"
                            variant="outline"
                            disabled={busy !== null || working}
                            onClick={() => visit('push')}
                        >
                            {busy === 'push' && <Spinner data-icon="inline-start" />}
                            Retry push
                        </Button>
                    )}
                </div>
            </AlertDescription>
        </Alert>
    );
}
