import { router } from '@inertiajs/react';
import { Check, CornerDownRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { draftStatusLabels, timeAgo } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { Draft } from '@/types';

const noun = {
    spec: 'Spec',
    tickets: 'Tickets',
    map: 'Map',
    efforts: 'Efforts',
    triage: 'outcome',
    proposed_issues: 'proposed Issues',
} as const;

/** Where a Draft stands, as a line of text. */
export function DraftStatusLine({ draft, className }: { draft: Draft; className?: string }) {
    return (
        <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground', className)}>
            <span
                className={cn(
                    'rounded-full border px-2 py-0.5 font-medium',
                    draft.status === 'pending' && 'border-amber-500/50 text-amber-600 dark:text-amber-400',
                    draft.status === 'approved' && 'text-foreground',
                )}
            >
                {draftStatusLabels[draft.status]}
            </span>
            <span>Submitted {timeAgo(draft.created_at)}</span>
        </p>
    );
}

/** The feedback the user sent back on a Draft. */
export function DraftFeedback({ draft }: { draft: Draft }) {
    if (draft.feedback === null || draft.feedback.trim() === '') {
        return null;
    }

    return (
        <div className="flex gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
            <CornerDownRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs font-medium text-muted-foreground">Your feedback</span>
                <p className="wrap-break-word whitespace-pre-wrap">{draft.feedback}</p>
            </div>
        </div>
    );
}

/**
 * Approve a pending Draft, or send it back with what should change, unless nothing can rework it.
 * Renders nothing once decided. Approving proposed Issues carries the ticked positions, under a
 * button label of its own.
 */
export function DraftDecision({
    draft,
    approval,
    reworkable = true,
}: {
    draft: Draft;
    approval?: { label: string; ticked: number[] };
    reworkable?: boolean;
}) {
    const [requesting, setRequesting] = useState(false);
    const [feedback, setFeedback] = useState('');
    const [sending, setSending] = useState(false);

    if (draft.status !== 'pending') {
        return null;
    }

    const send = (
        data: { decision: 'approve'; ticked?: number[] } | { decision: 'request_changes'; feedback: string },
    ) => {
        router.put(`/drafts/${draft.id}`, data, {
            preserveScroll: true,
            onStart: () => setSending(true),
            onFinish: () => setSending(false),
        });
    };

    const request = (event: FormEvent) => {
        event.preventDefault();
        if (feedback.trim() !== '') {
            send({ decision: 'request_changes', feedback: feedback.trim() });
        }
    };

    if (requesting) {
        return (
            <form onSubmit={request} className="flex flex-col gap-2">
                <Textarea
                    autoFocus
                    aria-label={`What should change in the ${noun[draft.kind]} Draft`}
                    placeholder="What should change? Claude Code revises the Draft and submits it again."
                    value={feedback}
                    onChange={(event) => setFeedback(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                            event.preventDefault();
                            event.currentTarget.form?.requestSubmit();
                        }
                        if (event.key === 'Escape') {
                            setRequesting(false);
                        }
                    }}
                    className="max-h-48"
                />
                <div className="flex items-center gap-2">
                    <Button type="submit" size="sm" disabled={sending || feedback.trim() === ''}>
                        Request changes
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setRequesting(false)}>
                        Cancel
                    </Button>
                    <span className="ml-auto text-xs text-muted-foreground">Ctrl+Enter sends</span>
                </div>
            </form>
        );
    }

    return (
        <div className="flex flex-wrap items-center gap-2">
            <Button
                size="sm"
                disabled={sending}
                onClick={() => send({ decision: 'approve', ticked: approval?.ticked })}
            >
                <Check data-icon="inline-start" />
                {approval?.label ?? `Approve ${noun[draft.kind]}`}
            </Button>
            {reworkable && (
                <Button variant="outline" size="sm" disabled={sending} onClick={() => setRequesting(true)}>
                    Request changes
                </Button>
            )}
        </div>
    );
}

/** Drafts that came before the one on screen, with the feedback that sent each one back. */
export function EarlierDrafts({ drafts }: { drafts: Draft[] }) {
    if (drafts.length === 0) {
        return null;
    }

    return (
        <details className="group rounded-lg border text-sm">
            <summary className="cursor-pointer rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                Earlier Drafts ({drafts.length})
            </summary>
            <ul className="flex flex-col gap-3 border-t px-3 py-3">
                {drafts.map((draft) => (
                    <li key={draft.id} className="flex flex-col gap-2">
                        <DraftStatusLine draft={draft} />
                        <DraftFeedback draft={draft} />
                    </li>
                ))}
            </ul>
        </details>
    );
}
