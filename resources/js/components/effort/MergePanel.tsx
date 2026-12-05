import { Link, router } from '@inertiajs/react';
import { Check, CircleCheck, Copy, ExternalLink, GitMerge } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EffortChangeLink } from '@/components/effort/EffortChange';
import { EmptyPane, PanelColumn, quietLink, SessionLinks } from '@/components/effort/SessionPane';
import { Markdown } from '@/components/Markdown';
import { Button } from '@/components/ui/button';
import { sessionsOfKind } from '@/lib/effort';
import { plural } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { EffortPageProps } from '@/types';

function ExternalAnchor({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className={cn(quietLink, 'flex w-fit items-center gap-1 text-xs')}
        >
            {children}
            <ExternalLink aria-hidden="true" className="size-3" />
        </a>
    );
}

/** Copies the write-up, for the user's own commit of a Folder Project's merged Change. */
function CopyMessage({ message }: { message: string }) {
    const [copied, setCopied] = useState(false);

    const copy = async () => {
        await navigator.clipboard.writeText(message);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
    };

    return (
        <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => void copy()}>
            {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
            <span aria-live="polite">{copied ? 'Copied' : 'Copy commit message'}</span>
        </Button>
    );
}

/** The write-up of an Effort, as its pull request or its merge commit, and the button that merges it into the Base branch. */
export function MergePanel({ effort, project, sessions }: EffortPageProps) {
    const [confirming, setConfirming] = useState(false);
    const [merging, setMerging] = useState(false);
    const mergeButton = useRef<HTMLButtonElement>(null);
    const pr = effort.pr;
    const prSessions = sessionsOfKind(sessions, 'pr');
    const viaPullRequest = project.merge_via === 'pull_request';
    const canMerge = effort.stage === 'merge' && effort.merge_blocked === null && effort.busy === null;
    const needs = viaPullRequest
        ? 'Merges through its open pull request on GitHub.'
        : project.folder
          ? `Brings in your folder’s latest changes, runs the Merge Gates, then writes only this Effort’s change into ${project.name}. You commit it yourself.`
          : `Merges in your own checkout of ${project.name}, which must be on ${project.base_branch} with no uncommitted changes. Nothing is pushed.`;

    const merge = () => {
        router.post(
            `/efforts/${effort.id}/merge`,
            {},
            { preserveScroll: true, onStart: () => setMerging(true), onFinish: () => setMerging(false) },
        );
    };

    if (pr === null) {
        return (
            <PanelColumn>
                {viaPullRequest ? (
                    <EmptyPane title="No pull request yet">
                        Claude Code writes the pull request’s title and description from the Effort’s change. They
                        appear here.
                    </EmptyPane>
                ) : (
                    <EmptyPane title="No merge commit message yet">
                        Claude Code writes the merge commit’s message from the Effort’s change. It appears here.
                    </EmptyPane>
                )}
                <EffortChangeLink change={effort.change} />
                <SessionLinks sessions={prSessions} />
            </PanelColumn>
        );
    }

    return (
        <>
            <PanelColumn
                footer={
                    effort.stage === 'merge' ? (
                        <div className="flex flex-wrap items-center gap-3">
                            <Button
                                ref={mergeButton}
                                size="sm"
                                disabled={!canMerge || merging}
                                onClick={() => setConfirming(true)}
                            >
                                <GitMerge data-icon="inline-start" />
                                Merge into {project.base_branch}
                            </Button>
                            {effort.merge_blocked === null ? (
                                <span className="text-xs text-muted-foreground">{needs}</span>
                            ) : (
                                <span role="status" className="text-xs text-destructive">
                                    {effort.merge_blocked}
                                </span>
                            )}
                        </div>
                    ) : undefined
                }
            >
                <div className="flex flex-col gap-2">
                    <p className="text-xs text-muted-foreground">
                        {viaPullRequest ? 'Pull request' : 'Merge commit'} from{' '}
                        <span className="font-mono">{effort.branch}</span> into{' '}
                        <span className="font-mono">{project.base_branch}</span>
                    </p>
                    <h2 className="text-lg font-semibold tracking-tight">{pr.title}</h2>
                    {project.folder ? (
                        <CopyMessage message={pr.message} />
                    ) : !viaPullRequest ? null : pr.url ? (
                        <ExternalAnchor href={pr.url}>
                            Opened as pull request{pr.number === null ? '' : ` #${pr.number}`}
                        </ExternalAnchor>
                    ) : (
                        <p className="text-xs text-muted-foreground">Not opened yet.</p>
                    )}
                    <EffortChangeLink change={effort.change} />
                </div>
                <Markdown>{pr.body}</Markdown>
                <SessionLinks sessions={prSessions} />
            </PanelColumn>

            <ConfirmDialog
                open={confirming}
                onOpenChange={setConfirming}
                title={`Merge into ${project.base_branch}?`}
                description={
                    viaPullRequest
                        ? `The pull request of “${effort.title}” is merged into the Base branch of ${project.name}. Loom cannot undo a merge.`
                        : project.folder
                          ? `The change of “${effort.title}” is written into the folder of ${project.name}, after your latest changes there are merged in and the Merge Gates pass. Its branch and Worktree are removed. Loom cannot undo a merge.`
                          : `The change of “${effort.title}” is merged into ${project.base_branch} in your checkout of ${project.name}, and its branch and Worktree are removed. Loom cannot undo a merge.`
                }
                confirmLabel="Merge"
                returnFocusTo={mergeButton}
                onConfirm={merge}
            />
        </>
    );
}

/** Where an Effort ends: what it produced, with links. */
export function DonePanel({ effort, project, tickets, sessions }: EffortPageProps) {
    return (
        <PanelColumn>
            <div className="flex items-start gap-3">
                <CircleCheck
                    aria-hidden="true"
                    className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400"
                />
                <div className="flex flex-col gap-1">
                    <h2 className="text-lg font-semibold tracking-tight">
                        {project.folder ? 'Written into the folder' : `Merged into ${project.base_branch}`}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                        This Effort is done. Its change is part of{' '}
                        {project.folder ? 'the folder of' : 'the Base branch of'}{' '}
                        <Link
                            href={`/projects/${project.id}`}
                            className="underline underline-offset-3 hover:text-foreground"
                        >
                            {project.name}
                        </Link>
                        .{project.folder && ' Review it and commit it yourself, with the commit message below.'}
                    </p>
                </div>
            </div>

            <dl className="grid gap-4 rounded-xl border p-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                    <dt className="text-xs text-muted-foreground">Spec</dt>
                    <dd className="text-sm">
                        {effort.spec === null ? (
                            'None'
                        ) : effort.spec.issue_url ? (
                            <ExternalAnchor href={effort.spec.issue_url}>
                                {effort.spec.issue_number === null
                                    ? effort.spec.title
                                    : `Issue #${effort.spec.issue_number}`}
                            </ExternalAnchor>
                        ) : (
                            effort.spec.title
                        )}
                    </dd>
                </div>
                <div className="flex flex-col gap-1">
                    <dt className="text-xs text-muted-foreground">Tickets</dt>
                    <dd className="text-sm">{plural(tickets.length, 'Ticket')} built</dd>
                </div>
                <div className="flex flex-col gap-1">
                    <dt className="text-xs text-muted-foreground">
                        {project.merge_via === 'pull_request' ? 'Pull request' : 'Merge commit'}
                    </dt>
                    <dd className="text-sm">
                        {effort.pr?.url ? (
                            <ExternalAnchor href={effort.pr.url}>
                                {effort.pr.number === null ? effort.pr.title : `#${effort.pr.number}`}
                            </ExternalAnchor>
                        ) : (
                            (effort.pr?.title ?? 'None')
                        )}
                    </dd>
                </div>
            </dl>

            {project.folder && effort.pr && (
                <section aria-labelledby="done-message" className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 id="done-message" className="text-sm font-medium">
                            Commit message
                        </h3>
                        <CopyMessage message={effort.pr.message} />
                    </div>
                    <pre className="rounded-xl border bg-muted/40 p-4 font-mono text-xs whitespace-pre-wrap">
                        {effort.pr.message}
                    </pre>
                </section>
            )}

            <section aria-labelledby="done-idea" className="flex flex-col gap-2">
                <h3 id="done-idea" className="text-sm font-medium">
                    The idea it started from
                </h3>
                <p className="text-sm whitespace-pre-wrap text-muted-foreground">{effort.idea}</p>
            </section>

            {sessions.length > 0 && (
                <section aria-labelledby="done-sessions" className="flex flex-col gap-2">
                    <h3 id="done-sessions" className="text-sm font-medium">
                        Sessions
                    </h3>
                    <SessionLinks sessions={sessions} />
                </section>
            )}
        </PanelColumn>
    );
}
