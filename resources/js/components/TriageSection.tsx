import { Link, router } from '@inertiajs/react';
import { ExternalLink, RefreshCw, Tags } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { attentionText } from '@/components/SessionStateBadge';
import { StartEffortDialog } from '@/components/StartEffortDialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { requestJson } from '@/lib/http';
import { issueCategoryLabels, issueStateLabels, timeAgo } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { IssueCategory, IssueNeedingTriage, IssueState, ListedIssue, ReadyIssue, TriageListing } from '@/types';

const categories: IssueCategory[] = ['bug', 'enhancement'];
const states: IssueState[] = ['needs-triage', 'needs-info', 'ready-for-agent', 'ready-for-human', 'wontfix'];

function IssueTitle({ issue }: { issue: ListedIssue }) {
    return (
        <a
            href={issue.url}
            target="_blank"
            rel="noreferrer"
            className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-medium hover:underline"
            title={`Open #${issue.number} on GitHub`}
        >
            <span className="shrink-0 font-mono text-xs text-muted-foreground">#{issue.number}</span>
            <span className="truncate">{issue.title}</span>
            <ExternalLink aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
        </a>
    );
}

function IssueLabels({ issue }: { issue: ListedIssue }) {
    return (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            {issue.category !== null && (
                <span className="rounded-full border px-2 py-0.5">{issueCategoryLabels[issue.category]}</span>
            )}
            {issue.replied ? (
                <span className={cn('font-medium', attentionText)}>Reporter replied</span>
            ) : (
                issue.state !== null && (
                    <span className="hidden rounded-full border px-2 py-0.5 sm:inline">
                        {issueStateLabels[issue.state]}
                    </span>
                )
            )}
            <span className="hidden w-24 text-right sm:inline">{timeAgo(issue.created_at)}</span>
        </span>
    );
}

/** The user's own Triage of an Issue: its category and state, and a comment of theirs, at once. */
function IssueLabelsDialog({
    projectId,
    issue,
    onDone,
}: {
    projectId: number;
    issue: ListedIssue;
    onDone: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [category, setCategory] = useState<IssueCategory>(issue.category ?? 'bug');
    const [state, setState] = useState<IssueState>(issue.state ?? 'needs-triage');
    const [comment, setComment] = useState('');
    const [saving, setSaving] = useState(false);
    const id = useId();

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Label #${issue.number} yourself`}
                    title="Label it yourself"
                >
                    <Tags />
                </Button>
            </DialogTrigger>
            <DialogContent>
                <form
                    className="grid gap-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        router.put(
                            `/projects/${projectId}/issue-labels`,
                            { issue: issue.number, category, state, comment },
                            {
                                preserveScroll: true,
                                onStart: () => setSaving(true),
                                onFinish: () => setSaving(false),
                                onSuccess: () => {
                                    setOpen(false);
                                    onDone();
                                },
                            },
                        );
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>Triage #{issue.number} yourself</DialogTitle>
                        <DialogDescription>
                            Loom labels the Issue at once, without a Session. Won&apos;t fix closes it, and settling it
                            ends a Triage that runs for it.
                        </DialogDescription>
                    </DialogHeader>
                    <fieldset className="grid gap-1.5">
                        <legend className="mb-1.5 text-sm font-medium">Category</legend>
                        <RadioGroup
                            value={category}
                            onValueChange={(value) => setCategory(value as IssueCategory)}
                            className="flex gap-4"
                        >
                            {categories.map((value) => (
                                <div key={value} className="flex items-center gap-2">
                                    <RadioGroupItem id={`${id}-${value}`} value={value} />
                                    <Label htmlFor={`${id}-${value}`} className="font-normal">
                                        {issueCategoryLabels[value]}
                                    </Label>
                                </div>
                            ))}
                        </RadioGroup>
                    </fieldset>
                    <fieldset className="grid gap-1.5">
                        <legend className="mb-1.5 text-sm font-medium">State</legend>
                        <RadioGroup
                            value={state}
                            onValueChange={(value) => setState(value as IssueState)}
                            className="gap-1.5"
                        >
                            {states.map((value) => (
                                <div key={value} className="flex items-center gap-2">
                                    <RadioGroupItem id={`${id}-${value}`} value={value} />
                                    <Label htmlFor={`${id}-${value}`} className="font-normal">
                                        {issueStateLabels[value]}
                                    </Label>
                                </div>
                            ))}
                        </RadioGroup>
                    </fieldset>
                    <div className="grid gap-1.5">
                        <Label htmlFor={`${id}-comment`}>Comment (optional)</Label>
                        <Textarea
                            id={`${id}-comment`}
                            value={comment}
                            onChange={(event) => setComment(event.target.value)}
                            placeholder="Posted on the Issue as you write it."
                            className="max-h-60 min-h-20"
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={saving}>
                            Apply
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function NeedsTriageRow({
    projectId,
    issue,
    onDone,
}: {
    projectId: number;
    issue: IssueNeedingTriage;
    onDone: () => void;
}) {
    const [starting, setStarting] = useState(false);
    const running = issue.triage !== null && issue.triage.session_id !== null;

    return (
        <li className="flex items-center gap-3 px-4 py-2 text-sm">
            <IssueTitle issue={issue} />
            <IssueLabels issue={issue} />
            <IssueLabelsDialog projectId={projectId} issue={issue} onDone={onDone} />
            <Button
                size="xs"
                variant={running ? 'outline' : 'default'}
                disabled={starting}
                onClick={() =>
                    router.post(
                        `/projects/${projectId}/triages`,
                        { issue: issue.number },
                        { onStart: () => setStarting(true), onFinish: () => setStarting(false) },
                    )
                }
            >
                {starting && <Spinner data-icon="inline-start" />}
                {running ? 'Continue' : 'Triage'}
            </Button>
        </li>
    );
}

function ReadyRow({
    projectId,
    refused,
    issue,
    onDone,
}: {
    projectId: number;
    refused: string | null;
    issue: ReadyIssue;
    onDone: () => void;
}) {
    return (
        <li className="flex items-center gap-3 px-4 py-2 text-sm">
            <IssueTitle issue={issue} />
            <IssueLabels issue={issue} />
            {issue.effort === null ? (
                <>
                    <IssueLabelsDialog projectId={projectId} issue={issue} onDone={onDone} />
                    <StartEffortDialog
                        projectId={projectId}
                        refused={refused}
                        issue={issue}
                        trigger={
                            <Button size="xs" disabled={refused !== null} title={refused ?? undefined}>
                                Start Effort
                            </Button>
                        }
                    />
                </>
            ) : (
                <Link
                    href={`/efforts/${issue.effort.id}`}
                    className="max-w-48 shrink-0 truncate text-xs text-muted-foreground hover:text-foreground hover:underline"
                >
                    In an Effort: {issue.effort.title}
                </Link>
            )}
        </li>
    );
}

/**
 * The Project's Issues as Loom reads them from GitHub: those that need triage, oldest first, and those
 * ready for an Effort. Read when the page opens and on Refresh, since asking GitHub takes a moment.
 */
export function TriageSection({ projectId, refused }: { projectId: number; refused: string | null }) {
    const [listing, setListing] = useState<TriageListing | null>(null);
    const [loading, setLoading] = useState(true);

    const load = useCallback(() => {
        setLoading(true);
        void requestJson<TriageListing>('GET', `/projects/${projectId}/issues`).then((result) => {
            setListing(result.ok ? result.data : { error: result.error });
            setLoading(false);
        });
    }, [projectId]);

    useEffect(load, [load]);

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
                <Button variant="outline" size="xs" disabled={loading} onClick={load}>
                    {loading ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
                    Refresh
                </Button>
            </div>
            {listing === null ? (
                <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                    Reading the Issues from GitHub…
                </p>
            ) : 'error' in listing ? (
                <Alert variant="destructive">
                    <AlertTitle>Loom couldn&apos;t read the Issues</AlertTitle>
                    <AlertDescription className="whitespace-pre-wrap">{listing.error}</AlertDescription>
                </Alert>
            ) : (
                <>
                    <h3 className="text-sm font-medium">Needs triage ({listing.needs_triage.length})</h3>
                    {listing.needs_triage.length === 0 ? (
                        <p className="rounded-xl border border-dashed px-4 py-4 text-center text-sm text-muted-foreground">
                            Nothing needs triage.
                        </p>
                    ) : (
                        <ul className="divide-y overflow-hidden rounded-xl border">
                            {listing.needs_triage.map((issue) => (
                                <NeedsTriageRow key={issue.number} projectId={projectId} issue={issue} onDone={load} />
                            ))}
                        </ul>
                    )}
                    <h3 className="text-sm font-medium">Ready for an Effort ({listing.ready.length})</h3>
                    {listing.ready.length === 0 ? (
                        <p className="rounded-xl border border-dashed px-4 py-4 text-center text-sm text-muted-foreground">
                            No Issue is ready for an Effort.
                        </p>
                    ) : (
                        <ul className="divide-y overflow-hidden rounded-xl border">
                            {listing.ready.map((issue) => (
                                <ReadyRow
                                    key={issue.number}
                                    projectId={projectId}
                                    refused={refused}
                                    issue={issue}
                                    onDone={load}
                                />
                            ))}
                        </ul>
                    )}
                </>
            )}
        </div>
    );
}
