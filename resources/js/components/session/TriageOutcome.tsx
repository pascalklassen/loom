import { CircleAlert, ExternalLink } from 'lucide-react';
import { DraftDecision, DraftFeedback, DraftStatusLine, EarlierDrafts } from '@/components/effort/DraftDecision';
import { FastForwardFailed } from '@/components/FastForwardFailed';
import { Markdown } from '@/components/Markdown';
import { Spinner } from '@/components/ui/spinner';
import { issueCategoryLabels, issueStateLabels } from '@/lib/labels';
import type { SessionTriage, TriageOutcomePayload } from '@/types';

/**
 * The Issue a Triage Session works on, and the outcome it submitted: the category, the state and the
 * comment Loom posts once the user approves it.
 */
export function TriageOutcome({ triage }: { triage: SessionTriage }) {
    const [latest, ...earlier] = triage.drafts;
    const outcome = latest?.payload as TriageOutcomePayload | undefined;

    return (
        <div className="flex max-h-[50%] shrink-0 flex-col gap-3 overflow-y-auto border-b px-4 py-3 text-sm">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-muted-foreground">Triage of</span>
                {triage.issue_url === null ? (
                    <span className="font-medium">
                        #{triage.issue_number} {triage.title}
                    </span>
                ) : (
                    <a
                        href={triage.issue_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium hover:underline"
                    >
                        #{triage.issue_number} {triage.title}
                        <ExternalLink aria-hidden="true" className="size-3 text-muted-foreground" />
                    </a>
                )}
                {triage.state === 'done' && <span className="text-xs text-muted-foreground">Done</span>}
                {triage.state === 'ended' && <span className="text-xs text-muted-foreground">Ended</span>}
                {triage.outcome === 'needs-info' && triage.state === 'running' && (
                    <span className="text-xs text-muted-foreground">Waiting for the reporter</span>
                )}
            </p>
            {triage.busy !== null && (
                <p role="status" className="flex items-center gap-2 text-xs">
                    <Spinner className="size-3.5" />
                    {triage.busy}
                </p>
            )}
            {triage.fast_forward_failed !== null && (
                <FastForwardFailed
                    landed="The Triage's documents landed."
                    baseBranch={triage.base_branch}
                    reason={triage.fast_forward_failed}
                    projectId={triage.project_id}
                />
            )}
            {triage.error !== null && (
                <p role="alert" className="flex items-start gap-2 text-destructive">
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span className="wrap-break-word whitespace-pre-wrap">{triage.error}</span>
                </p>
            )}
            {latest !== undefined && outcome !== undefined && (
                <div className="flex flex-col gap-2 rounded-xl border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">Outcome</span>
                        <span className="rounded-full border px-2 py-0.5 text-xs">
                            {issueCategoryLabels[outcome.category]}
                        </span>
                        <span className="rounded-full border px-2 py-0.5 text-xs">
                            {issueStateLabels[outcome.state]}
                        </span>
                    </div>
                    <DraftStatusLine draft={latest} />
                    <Markdown className="text-sm">{outcome.comment}</Markdown>
                    <DraftFeedback draft={latest} />
                    {triage.busy === null && triage.state === 'running' && <DraftDecision draft={latest} />}
                    <EarlierDrafts drafts={earlier} />
                </div>
            )}
        </div>
    );
}
