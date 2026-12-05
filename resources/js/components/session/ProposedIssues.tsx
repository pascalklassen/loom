import { useState } from 'react';
import { DraftDecision, DraftFeedback, DraftStatusLine, EarlierDrafts } from '@/components/effort/DraftDecision';
import { Markdown } from '@/components/Markdown';
import { Checkbox } from '@/components/ui/checkbox';
import { issueCategoryLabels, issueTargetLabels, plural } from '@/lib/labels';
import type { Draft, ProposedIssuesPayload } from '@/types';

/**
 * Proposed Issues, latest Draft first: the user ticks the ones Loom files on their target's Tracker.
 * A Retro's can be sent back with changes; an Architecture scan's leftovers are filed or dropped.
 */
export function ProposedIssues({
    drafts,
    title = 'Proposed Issues',
    reworkable = true,
}: {
    drafts: Draft[];
    title?: string;
    reworkable?: boolean;
}) {
    const [latest, ...earlier] = drafts;

    if (latest === undefined) {
        return null;
    }

    return (
        <div className="flex max-h-[50%] shrink-0 flex-col gap-3 overflow-y-auto border-b px-4 py-3 text-sm">
            <div className="flex flex-col gap-2 rounded-xl border p-3">
                <span className="font-medium">{title}</span>
                <DraftStatusLine draft={latest} />
                {/* Keyed, so a reworked Draft starts with every Issue ticked again. */}
                <LatestDraft key={latest.id} draft={latest} reworkable={reworkable} />
                <EarlierDrafts drafts={earlier} />
            </div>
        </div>
    );
}

function LatestDraft({ draft, reworkable }: { draft: Draft; reworkable: boolean }) {
    const { issues } = draft.payload as ProposedIssuesPayload;
    const pending = draft.status === 'pending';
    const [ticked, setTicked] = useState<number[]>(() => issues.map((_, index) => index + 1));
    const toggle = (position: number, on: boolean) =>
        setTicked((current) =>
            on ? [...current, position].sort((a, b) => a - b) : current.filter((ticked) => ticked !== position),
        );

    return (
        <>
            {issues.length === 0 ? (
                <p className="text-muted-foreground">Nothing was found worth filing.</p>
            ) : (
                <ul className="flex flex-col gap-2">
                    {issues.map((issue, index) => {
                        const position = index + 1;
                        const id = `proposed-issue-${draft.id}-${position}`;

                        return (
                            <li key={position} className="flex gap-2.5 rounded-lg border px-3 py-2">
                                {pending && (
                                    <Checkbox
                                        id={id}
                                        className="mt-0.5"
                                        checked={ticked.includes(position)}
                                        onCheckedChange={(checked) => toggle(position, checked === true)}
                                    />
                                )}
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <label htmlFor={pending ? id : undefined} className="font-medium">
                                            {issue.title}
                                        </label>
                                        <span className="rounded-full border px-2 py-0.5 text-xs">
                                            {issueCategoryLabels[issue.category]}
                                        </span>
                                        <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                                            {issueTargetLabels[issue.target]}
                                        </span>
                                        {issue.number !== undefined && (
                                            <span className="text-xs text-muted-foreground">
                                                Filed as #{issue.number}
                                            </span>
                                        )}
                                    </div>
                                    <details className="group">
                                        <summary className="cursor-pointer text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                                            Body
                                        </summary>
                                        <Markdown className="mt-1 text-sm">{issue.body}</Markdown>
                                    </details>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
            <DraftFeedback draft={draft} />
            <DraftDecision
                draft={draft}
                reworkable={reworkable}
                approval={{
                    label: ticked.length === 0 ? 'File nothing' : `File ${plural(ticked.length, 'Issue')}`,
                    ticked,
                }}
            />
        </>
    );
}
