import { Head, router } from '@inertiajs/react';
import { ArrowRight, CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { GatesPanel } from '@/components/effort/GatesPanel';
import { ImplementPanel } from '@/components/effort/ImplementPanel';
import { DonePanel, MergePanel } from '@/components/effort/MergePanel';
import { ReviewPanel } from '@/components/effort/ReviewPanel';
import { SessionPane } from '@/components/effort/SessionPane';
import { SpecPanel } from '@/components/effort/SpecPanel';
import { StageRail } from '@/components/effort/StageRail';
import { TicketsPanel } from '@/components/effort/TicketsPanel';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { sessionsOfKind } from '@/lib/effort';
import { stageLabels } from '@/lib/labels';
import type { EffortPageProps, Stage } from '@/types';

function StagePanel({ stage, props }: { stage: Stage; props: EffortPageProps }) {
    switch (stage) {
        case 'grill':
            return (
                <SessionPane
                    sessions={sessionsOfKind(props.sessions, 'grill')}
                    claude={props.claude}
                    empty="The Grill Session, where you and Claude Code agree on the design, has not started yet."
                />
            );
        case 'spec':
            return <SpecPanel {...props} />;
        case 'tickets':
            return <TicketsPanel {...props} />;
        case 'implement':
            return <ImplementPanel {...props} />;
        case 'review':
            return <ReviewPanel {...props} />;
        case 'gates':
            return <GatesPanel {...props} />;
        case 'merge':
            return <MergePanel {...props} />;
        case 'done':
            return <DonePanel {...props} />;
    }
}

export default function Show(props: EffortPageProps) {
    const { effort, project } = props;
    const [advancing, setAdvancing] = useState(false);
    // Looking back lasts until the Effort moves on: then the new Stage is what matters.
    const [lookingBack, setLookingBack] = useState<{ from: Stage; at: Stage } | null>(null);
    const viewed = lookingBack !== null && lookingBack.from === effort.stage ? lookingBack.at : effort.stage;
    const next = effort.next;

    const advance = () => {
        router.post(
            `/efforts/${effort.id}/advance`,
            {},
            { preserveScroll: true, onStart: () => setAdvancing(true), onFinish: () => setAdvancing(false) },
        );
    };

    return (
        <>
            <Head title={effort.title} />
            <PageHeader
                title={effort.title}
                crumbs={[{ label: project.name, href: `/projects/${project.id}` }]}
                meta={
                    <span
                        className="hidden max-w-64 shrink-0 truncate font-mono text-xs text-muted-foreground md:inline"
                        title={`Branch ${effort.branch}`}
                    >
                        {effort.branch}
                    </span>
                }
            >
                {next !== null && (
                    <Button
                        size="sm"
                        disabled={next.blocked !== null || advancing || effort.busy !== null}
                        aria-describedby={next.blocked !== null ? 'advance-blocked' : undefined}
                        onClick={advance}
                    >
                        {next.label}
                        <ArrowRight data-icon="inline-end" />
                    </Button>
                )}
            </PageHeader>

            <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-1.5">
                <StageRail
                    current={effort.stage}
                    viewed={viewed}
                    onView={(stage) =>
                        setLookingBack(stage === effort.stage ? null : { from: effort.stage, at: stage })
                    }
                />
                <div className="ml-auto flex min-w-0 flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                    {viewed !== effort.stage && (
                        <span>
                            Looking back at {stageLabels[viewed]}.{' '}
                            <button
                                type="button"
                                onClick={() => setLookingBack(null)}
                                className="rounded-sm font-medium text-foreground underline underline-offset-3 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                            >
                                Go to {stageLabels[effort.stage]}
                            </button>
                        </span>
                    )}
                    {next?.blocked && <span id="advance-blocked">{next.blocked}</span>}
                </div>
            </div>

            {effort.busy !== null && (
                <div
                    role="status"
                    className="flex min-h-8 shrink-0 items-center gap-2 border-b bg-muted/40 px-4 py-1.5 text-xs"
                >
                    <Spinner aria-hidden="true" role="presentation" aria-label={undefined} className="size-3.5" />
                    {effort.busy}
                </div>
            )}

            {effort.error !== null && (
                <div
                    role="alert"
                    className="flex shrink-0 items-start gap-2 border-b border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive"
                >
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <p className="font-medium">The last step failed</p>
                        <p className="wrap-break-word whitespace-pre-wrap">{effort.error}</p>
                    </div>
                </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col">
                <StagePanel key={viewed} stage={viewed} props={props} />
            </div>
        </>
    );
}
