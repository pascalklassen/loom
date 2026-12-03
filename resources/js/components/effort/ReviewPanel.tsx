import { router } from '@inertiajs/react';
import { Wrench } from 'lucide-react';
import { useState } from 'react';
import { EffortChangeLink } from '@/components/effort/EffortChange';
import { EmptyPane, PanelColumn, SessionPane, SplitPanel } from '@/components/effort/SessionPane';
import { Markdown } from '@/components/Markdown';
import { Button } from '@/components/ui/button';
import { sessionsOfKind } from '@/lib/effort';
import { plural } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { EffortPageProps, ReviewFinding } from '@/types';

const axes: { axis: ReviewFinding['axis']; title: string; hint: string }[] = [
    { axis: 'standards', title: 'Standards', hint: 'Does the change follow the Project’s coding standards?' },
    { axis: 'spec', title: 'Spec', hint: 'Does the change do what the Spec asked for?' },
];

const severities: Record<ReviewFinding['severity'], { label: string; tone: string; rank: number }> = {
    blocker: { label: 'Blocker', tone: 'border-destructive/50 text-destructive', rank: 0 },
    important: { label: 'Important', tone: 'border-amber-500/50 text-amber-600 dark:text-amber-400', rank: 1 },
    nit: { label: 'Nit', tone: 'text-muted-foreground', rank: 2 },
};

function Finding({ finding }: { finding: ReviewFinding }) {
    const severity = severities[finding.severity];

    return (
        <li className="flex flex-col gap-1.5 px-4 py-3">
            <div className="flex items-baseline gap-2.5">
                <span
                    className={cn(
                        'shrink-0 rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium',
                        severity.tone,
                    )}
                >
                    {severity.label}
                </span>
                <span className="min-w-0 text-sm font-medium">{finding.title}</span>
            </div>
            {finding.file !== null && (
                <p className="font-mono text-xs break-all text-muted-foreground">
                    {finding.file}
                    {finding.line === null ? '' : `:${finding.line}`}
                </p>
            )}
            {finding.detail.trim() !== '' && <Markdown>{finding.detail}</Markdown>}
        </li>
    );
}

function ReviewAside({ effort }: Pick<EffortPageProps, 'effort'>) {
    const [sending, setSending] = useState(false);
    const review = effort.review;

    if (review === null) {
        return (
            <>
                <EmptyPane title="No review yet">
                    Claude Code reviews the Effort’s whole change against the Project’s standards and the Spec. Its
                    findings appear here.
                </EmptyPane>
                <div className="flex justify-center pb-6">
                    <EffortChangeLink change={effort.change} />
                </div>
            </>
        );
    }

    const fix = () => {
        router.post(
            `/efforts/${effort.id}/fixes`,
            { source: 'review' },
            { preserveScroll: true, onStart: () => setSending(true), onFinish: () => setSending(false) },
        );
    };

    const canFix = review.findings.length > 0 && !review.fixed;

    return (
        <PanelColumn
            footer={
                canFix ? (
                    <div className="flex flex-wrap items-center gap-3">
                        <Button size="sm" disabled={sending} onClick={fix}>
                            <Wrench data-icon="inline-start" />
                            Fix findings
                        </Button>
                        <span className="text-xs text-muted-foreground">
                            Sends all {plural(review.findings.length, 'finding')} to Claude Code in a new Session.
                        </span>
                    </div>
                ) : undefined
            }
        >
            <div className="flex flex-col gap-2">
                <h2 className="text-lg font-semibold tracking-tight">
                    {review.findings.length === 0 ? 'No findings' : plural(review.findings.length, 'finding')}
                </h2>
                {review.fixed && review.findings.length > 0 && (
                    <p className="text-xs text-muted-foreground">These findings were sent to Claude Code to fix.</p>
                )}
                <EffortChangeLink change={effort.change} />
            </div>
            {review.summary.trim() !== '' && <Markdown>{review.summary}</Markdown>}

            {axes.map(({ axis, title, hint }) => {
                const findings = review.findings
                    .filter((finding) => finding.axis === axis)
                    .sort((a, b) => severities[a.severity].rank - severities[b.severity].rank);

                return (
                    <section key={axis} aria-labelledby={`review-${axis}`} className="flex flex-col gap-2">
                        <div className="flex flex-col gap-0.5">
                            <h3 id={`review-${axis}`} className="text-sm font-medium">
                                {title}{' '}
                                <span className="font-normal text-muted-foreground tabular-nums">
                                    {findings.length}
                                </span>
                            </h3>
                            <p className="text-xs text-muted-foreground">{hint}</p>
                        </div>
                        {findings.length === 0 ? (
                            <p className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
                                Nothing found on this axis.
                            </p>
                        ) : (
                            <ul className="divide-y rounded-xl border">
                                {findings.map((finding) => (
                                    <Finding
                                        key={`${finding.title}:${finding.file}:${finding.line}`}
                                        finding={finding}
                                    />
                                ))}
                            </ul>
                        )}
                    </section>
                );
            })}
        </PanelColumn>
    );
}

export function ReviewPanel({ effort, sessions, claude }: EffortPageProps) {
    return (
        <SplitPanel
            asideLabel="Findings"
            session={
                <SessionPane
                    sessions={sessionsOfKind(sessions, 'review', 'fix')}
                    claude={claude}
                    empty="The review Session has not started yet."
                />
            }
            aside={<ReviewAside effort={effort} />}
        />
    );
}
