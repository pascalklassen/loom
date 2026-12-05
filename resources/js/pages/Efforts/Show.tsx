import { Head, router } from '@inertiajs/react';
import { ArrowRight, CircleAlert, CircleSlash, Ellipsis } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { BumpSelect } from '@/components/BumpSelect';
import { ChangesSheet } from '@/components/changes/ChangesSheet';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EffortChangeButton, OpenEffortChange } from '@/components/effort/EffortChange';
import { GatesPanel } from '@/components/effort/GatesPanel';
import { ImplementPanel } from '@/components/effort/ImplementPanel';
import { DonePanel, MergePanel } from '@/components/effort/MergePanel';
import { ReviewPanel } from '@/components/effort/ReviewPanel';
import { SessionPane } from '@/components/effort/SessionPane';
import { SpecPanel } from '@/components/effort/SpecPanel';
import { StageRail } from '@/components/effort/StageRail';
import { TicketsPanel } from '@/components/effort/TicketsPanel';
import { type ModelChoice, ModelPicker } from '@/components/ModelPicker';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { sessionsOfKind } from '@/lib/effort';
import { routeLabels, stageLabels } from '@/lib/labels';
import { levelFor } from '@/lib/reasoning';
import type { EffortPageProps, EffortProject, Stage } from '@/types';

/** What ending an Effort cleans up, naming GitHub only where the Project's Tracker or merge route uses it. */
function EndDescription({ project }: { project: EffortProject }) {
    const onGithub = [
        project.merge_via === 'pull_request' && 'its pull request is closed and its branch is deleted',
        project.tracker === 'github' && 'its issues are closed',
    ].filter(Boolean);

    return (
        <>
            Its Sessions end, and its Worktrees and branches are removed, together with any uncommitted or unmerged work
            in them.{onGithub.length > 0 && ` On GitHub, ${onGithub.join(', and ')}.`} The Transcripts stay readable.
        </>
    );
}

function StagePanel({ stage, props }: { stage: Stage; props: EffortPageProps }) {
    switch (stage) {
        case 'diagnose':
            return (
                <SessionPane
                    sessions={sessionsOfKind(props.sessions, 'diagnose')}
                    claude={props.claude}
                    empty="The Diagnose Session, where Claude Code finds the bug's cause and fixes it, has not started yet."
                />
            );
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
            // A Quick Effort has no Tickets: its Grill Session builds the design it agreed.
            if (props.effort.route === 'quick') {
                return (
                    <SessionPane
                        sessions={sessionsOfKind(props.sessions, 'grill')}
                        claude={props.claude}
                        empty="The Grill Session, which builds the design it agreed, has not started yet."
                    />
                );
            }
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
    const [ending, setEnding] = useState(false);
    const [changesOpen, setChangesOpen] = useState(false);
    const openChanges = useCallback(() => setChangesOpen(true), []);
    const menuButton = useRef<HTMLButtonElement>(null);
    const over = effort.ended_at !== null || effort.stage === 'done';
    // Looking back lasts until the Effort moves on: then the new Stage is what matters.
    const [lookingBack, setLookingBack] = useState<{ from: Stage; at: Stage } | null>(null);
    const viewed = lookingBack !== null && lookingBack.from === effort.stage ? lookingBack.at : effort.stage;
    const next = effort.next;
    const alternative = next?.alternative ?? null;
    // A model picked for one move doesn't carry over to the next.
    const [picked, setPicked] = useState<{ stage: Stage; choice: ModelChoice } | null>(null);
    const stageDefault = (): ModelChoice | null => {
        if (next?.model == null) {
            return null;
        }
        const model = next.model.model ?? 'default';
        const known = props.claude.models.find((candidate) => candidate.value === model);

        return {
            model,
            reasoningLevel: next.model.reasoning_level ?? (known ? levelFor(known, null) : null),
        };
    };
    const pickedHere = picked !== null && picked.stage === next?.stage ? picked.choice : null;
    const choice = pickedHere ?? stageDefault();

    const advance = (stage: Stage) => {
        const chosen = pickedHere ? { model: pickedHere.model, reasoning_level: pickedHere.reasoningLevel } : {};

        router.post(
            `/efforts/${effort.id}/advance`,
            { stage, ...chosen },
            {
                preserveScroll: true,
                onStart: () => setAdvancing(true),
                onFinish: () => setAdvancing(false),
            },
        );
    };

    return (
        <OpenEffortChange value={openChanges}>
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
                {effort.change !== null && <EffortChangeButton change={effort.change} />}
                {project.versioned && (
                    <BumpSelect
                        quiet
                        value={effort.bump}
                        disabled={over}
                        placeholder="Bump: not set"
                        onChange={(bump) =>
                            router.put(`/efforts/${effort.id}/bump`, { bump }, { preserveScroll: true })
                        }
                        className="hidden sm:flex"
                    />
                )}
                {next !== null && choice !== null && (
                    <ModelPicker
                        models={props.claude.models}
                        value={choice}
                        onChange={(changed) => setPicked({ stage: next.stage, choice: changed })}
                        disabled={next.blocked !== null || advancing || effort.busy !== null}
                    />
                )}
                {next !== null && alternative !== null && (
                    <Button
                        size="sm"
                        variant="outline"
                        disabled={next.blocked !== null || advancing || effort.busy !== null}
                        aria-describedby={next.blocked !== null ? 'advance-blocked' : undefined}
                        onClick={() => advance(alternative.stage)}
                    >
                        {alternative.label}
                    </Button>
                )}
                {next !== null && (
                    <Button
                        size="sm"
                        disabled={next.blocked !== null || advancing || effort.busy !== null}
                        aria-describedby={next.blocked !== null ? 'advance-blocked' : undefined}
                        onClick={() => advance(next.stage)}
                    >
                        {next.label}
                        <ArrowRight data-icon="inline-end" />
                    </Button>
                )}
                {!over && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button ref={menuButton} variant="ghost" size="icon-sm" aria-label="Effort actions">
                                <Ellipsis />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                variant="destructive"
                                disabled={effort.busy !== null}
                                onSelect={() => setEnding(true)}
                            >
                                End Effort…
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </PageHeader>

            <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-1.5">
                <span
                    className="shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium"
                    title="The Route decides which Stages the Effort travels"
                >
                    {routeLabels[effort.route]} Route
                </span>
                <StageRail
                    stages={effort.stages}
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
                    {alternative !== null && effort.recommended_route !== null && (
                        <span>
                            Claude Code recommends{' '}
                            <span className="font-medium text-foreground">{routeLabels[effort.recommended_route]}</span>
                            {effort.route_reason !== null && `: ${effort.route_reason}`}
                        </span>
                    )}
                    {next?.blocked && <span id="advance-blocked">{next.blocked}</span>}
                </div>
            </div>

            {effort.ended_at !== null && (
                <div
                    role="status"
                    className="flex min-h-8 shrink-0 items-center gap-2 border-b bg-muted/40 px-4 py-1.5 text-xs"
                >
                    <CircleSlash aria-hidden="true" className="size-3.5" />
                    This Effort was ended in its {stageLabels[effort.stage]} Stage. Its Sessions and Drafts can still be
                    read.
                </div>
            )}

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

            <ConfirmDialog
                open={ending}
                onOpenChange={setEnding}
                title="End this Effort?"
                description={<EndDescription project={project} />}
                confirmLabel="End Effort"
                destructive
                returnFocusTo={menuButton}
                onConfirm={() => router.delete(`/efforts/${effort.id}`, { preserveScroll: true })}
            />

            <ChangesSheet
                open={changesOpen}
                onOpenChange={setChangesOpen}
                title={effort.title}
                url={`/efforts/${effort.id}/change`}
                reloadKey={effort}
            />
        </OpenEffortChange>
    );
}
