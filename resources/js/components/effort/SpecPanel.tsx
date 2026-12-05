import { ExternalLink } from 'lucide-react';
import { DraftDecision, DraftFeedback, DraftStatusLine, EarlierDrafts } from '@/components/effort/DraftDecision';
import { EmptyPane, PanelColumn, quietLink, SessionPane, SplitPanel } from '@/components/effort/SessionPane';
import { Markdown } from '@/components/Markdown';
import { sessionsOfKind, specPayload } from '@/lib/effort';
import { bumpLabels } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { EffortPageProps } from '@/types';

function SpecAside({ effort, drafts }: Pick<EffortPageProps, 'effort' | 'drafts'>) {
    const specDrafts = drafts.filter((draft) => draft.kind === 'spec');
    const latest = specDrafts[0];
    const drafted = latest === undefined ? null : specPayload(latest);
    // Once approved, the Effort's own Spec is the one that counts.
    const spec = effort.spec !== null && (latest === undefined || latest.status === 'approved') ? effort.spec : drafted;

    if (spec === null) {
        return (
            <EmptyPane title="No Spec yet">
                When the design is agreed, Claude Code writes it up and submits the Spec here for you to approve.
            </EmptyPane>
        );
    }

    return (
        <PanelColumn footer={latest?.status === 'pending' ? <DraftDecision draft={latest} /> : undefined}>
            <div className="flex flex-col gap-2">
                {latest !== undefined && <DraftStatusLine draft={latest} />}
                <h2 className="text-lg font-semibold tracking-tight">{spec.title}</h2>
                {effort.spec?.issue_url && (
                    <a
                        href={effort.spec.issue_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className={cn(quietLink, 'flex w-fit items-center gap-1 text-xs')}
                    >
                        Published as issue{effort.spec.issue_number === null ? '' : ` #${effort.spec.issue_number}`}
                        <ExternalLink aria-hidden="true" className="size-3" />
                    </a>
                )}
                {effort.spec?.path && (
                    <p className="text-xs text-muted-foreground">
                        Published as <code className="font-mono wrap-break-word">{effort.spec.path}</code>
                    </p>
                )}
            </div>
            {latest?.status === 'changes_requested' && (
                <div className="flex flex-col gap-2">
                    <DraftFeedback draft={latest} />
                    <p className="text-xs text-muted-foreground">
                        Claude Code is revising the Spec and will submit it again.
                    </p>
                </div>
            )}
            {'bump' in spec && spec.bump !== null && (
                <p className="text-sm text-muted-foreground">
                    Bump: <span className="font-medium text-foreground">{bumpLabels[spec.bump]}</span>
                    {spec.bump_reason ? ` · ${spec.bump_reason}` : ''}
                </p>
            )}
            <Markdown>{spec.body}</Markdown>
            <EarlierDrafts drafts={specDrafts.slice(1)} />
        </PanelColumn>
    );
}

export function SpecPanel({ effort, drafts, sessions, claude }: EffortPageProps) {
    return (
        <SplitPanel
            asideLabel="Spec"
            session={
                <SessionPane
                    sessions={sessionsOfKind(sessions, 'grill')}
                    claude={claude}
                    empty="The Grill Session writes the Spec. It has not started yet."
                />
            }
            aside={<SpecAside effort={effort} drafts={drafts} />}
        />
    );
}
