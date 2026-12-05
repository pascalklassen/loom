import { Head, Link, router } from '@inertiajs/react';
import { CircleSlash, Ellipsis, GitBranch } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DraftDecision, DraftFeedback, DraftStatusLine, EarlierDrafts } from '@/components/effort/DraftDecision';
import { PanelColumn, SessionPane, SplitPanel } from '@/components/effort/SessionPane';
import { FastForwardFailed } from '@/components/FastForwardFailed';
import { Markdown } from '@/components/Markdown';
import { PageHeader } from '@/components/PageHeader';
import { StepFailedBanner } from '@/components/StepFailedBanner';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { effortsPayload, mapPayload, sessionsOfKind } from '@/lib/effort';
import { decisionKindLabels, effortStanding, mapStateLabels, routeLabels } from '@/lib/labels';
import type {
    ClaudeInfo,
    DecisionKind,
    DecisionState,
    Draft,
    EffortsDraftPayload,
    PaneSession,
    ListedEffort,
    MapDraftPayload,
    MapState,
    Tracker,
} from '@/types';

/** A charted Decision, with the Decisions blocking it by name. */
type ShownDecision = {
    id: number;
    title: string;
    question: string;
    kind: DecisionKind;
    hitl: boolean;
    state: DecisionState;
    answer: string | null;
    /** The answer in one line. */
    gist: string | null;
    /** The local branch a prototype's code moved to, which never merges. */
    prototype_branch: string | null;
    /** Why a resolution ruled it out of scope or invalidated it. */
    reason: string | null;
    blocked_by: string[];
    /** The blockers not resolved or ruled out yet. */
    waits_on: string[];
    /** The Decision's sub-issue of the Map's issue, on GitHub. */
    issue_number: number | null;
    issue_url: string | null;
};

type ShowProps = {
    map: {
        id: number;
        title: string;
        idea: string;
        branch: string;
        state: MapState;
        busy: string | null;
        error: string | null;
        /** Why the checkout's Base branch was left behind after the Map's documents merged. */
        fast_forward_failed: string | null;
        ended_at: string | null;
        /** Where the Map leads, once Charting has named it. */
        destination: string | null;
        notes: string | null;
        /** What is not yet specified. */
        fog: string[];
        out_of_scope: string[];
        /** The pull request the Map's documents merge by, once it is open. */
        pr_number: number | null;
        pr_url: string | null;
        /** The Map's issue, once GitHub publishes it. */
        issue_number: number | null;
        issue_url: string | null;
    };
    project: { id: number; name: string; folder: boolean; tracker: Tracker; base_branch: string };
    claude: ClaudeInfo;
    decisions: {
        /** Resolved, in the order they were charted. */
        so_far: ShownDecision[];
        /** Open or running, with nothing blocking them. */
        frontier: ShownDecision[];
        blocked: ShownDecision[];
        /** Ruled out of scope or invalidated by a resolution. */
        ruled_out: ShownDecision[];
    };
    /** The Map's Drafts, newest first. */
    drafts: Draft[];
    /** The Efforts the Map handed off, in the order it proposed them. */
    efforts: ListedEffort[];
    sessions: PaneSession[];
};

function Part({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2">
            <h2 className="text-sm font-medium">{title}</h2>
            {children}
        </section>
    );
}

function List({ items }: { items: string[] }) {
    return (
        <ul className="list-disc space-y-1 pl-5 text-sm">
            {items.map((item) => (
                <li key={item}>{item}</li>
            ))}
        </ul>
    );
}

function KindLine({ kind, hitl, children }: { kind: DecisionKind; hitl: boolean; children?: ReactNode }) {
    return (
        <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <span>
                {decisionKindLabels[kind]} · {hitl ? 'HITL' : 'AFK'}
            </span>
            {children}
        </span>
    );
}

function IssueLink({ href, number }: { href: string; number: number | null }) {
    return (
        <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="w-fit text-xs text-muted-foreground underline underline-offset-3 hover:text-foreground"
        >
            Issue #{number}
        </a>
    );
}

/** A Decision by name, with its question behind it. */
function DecisionItem({
    decision,
    action,
    children,
}: {
    decision: ShownDecision;
    action?: ReactNode;
    children?: ReactNode;
}) {
    return (
        <li id={`decision-${decision.id}`} className="flex scroll-mt-4 items-start gap-2">
            <details className="group min-w-0 flex-1">
                <summary className="flex cursor-pointer list-none flex-col gap-0.5 rounded-md px-2 py-1.5 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                    <span className="text-sm font-medium">{decision.title}</span>
                    <KindLine kind={decision.kind} hitl={decision.hitl}>
                        {children}
                    </KindLine>
                    {decision.prototype_branch !== null && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                            <GitBranch className="size-3 shrink-0" aria-hidden />
                            <span className="sr-only">Prototype branch</span>
                            <code className="truncate font-mono">{decision.prototype_branch}</code>
                        </span>
                    )}
                </summary>
                <div className="flex flex-col gap-2 px-2 pt-1 pb-2">
                    <Markdown className="text-sm">{decision.question}</Markdown>
                    {decision.answer !== null && <Markdown className="text-sm">{decision.answer}</Markdown>}
                    {decision.issue_url !== null && (
                        <IssueLink href={decision.issue_url} number={decision.issue_number} />
                    )}
                </div>
            </details>
            {action !== null && action !== undefined && <div className="shrink-0 pt-1">{action}</div>}
        </li>
    );
}

function Decisions({
    decisions,
    line,
    action,
}: {
    decisions: ShownDecision[];
    line: (decision: ShownDecision) => ReactNode;
    action?: (decision: ShownDecision) => ReactNode;
}) {
    return (
        <ul className="-mx-2 flex flex-col">
            {decisions.map((decision) => (
                <DecisionItem key={decision.id} decision={decision} action={action?.(decision)}>
                    {line(decision)}
                </DecisionItem>
            ))}
        </ul>
    );
}

/** A button that posts to one of a Decision's sub-resources: starting it, or Reopening it. */
function DecisionAction({ decision, action, label }: { decision: ShownDecision; action: string; label: string }) {
    const [posting, setPosting] = useState(false);

    return (
        <Button
            size="sm"
            variant="outline"
            disabled={posting}
            aria-label={`${label} ${decision.title}`}
            onClick={() =>
                router.post(
                    `/decisions/${decision.id}/${action}`,
                    {},
                    {
                        preserveScroll: true,
                        onStart: () => setPosting(true),
                        onFinish: () => setPosting(false),
                    },
                )
            }
        >
            {posting && <Spinner aria-hidden="true" role="presentation" aria-label={undefined} />}
            {label}
        </Button>
    );
}

/** How a Decision on the frontier stands: running, or open again with the answer it had before. */
function frontierLine(decision: ShownDecision): ReactNode {
    if (decision.state === 'running') {
        return 'Running';
    }

    return decision.gist !== null ? `Reopened, was: ${decision.gist}` : null;
}

/** The Efforts the Map handed off, each linking to its page. */
function HandedOff({ efforts }: { efforts: ListedEffort[] }) {
    return (
        <Part title="Efforts">
            <ul className="-mx-2 flex flex-col">
                {efforts.map((effort) => (
                    <li key={effort.id}>
                        <Link
                            href={`/efforts/${effort.id}`}
                            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
                        >
                            <span className="min-w-0 flex-1 truncate font-medium">{effort.title}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">{routeLabels[effort.route]}</span>
                            <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs">
                                {effortStanding(effort)}
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>
        </Part>
    );
}

/** The Map at low resolution: where it leads, the Decisions on the way there, and the fog left. */
function Charted({ map, decisions, efforts }: Pick<ShowProps, 'map' | 'decisions' | 'efforts'>) {
    const wayfinding = map.ended_at === null && map.state === 'wayfinding';

    return (
        <>
            {efforts.length > 0 && <HandedOff efforts={efforts} />}
            {map.state === 'done' && efforts.length === 0 && (
                <p className="text-sm text-muted-foreground">
                    The Map handed off no Efforts: its documents merged into the Base branch, and its Destination was a
                    decision.
                </p>
            )}
            <Part title="Idea">
                <Markdown className="text-sm">{map.idea}</Markdown>
            </Part>
            {map.destination !== null && (
                <Part title="Destination">
                    <Markdown className="text-sm">{map.destination}</Markdown>
                </Part>
            )}
            {map.notes !== null && (
                <Part title="Notes">
                    <Markdown className="text-sm">{map.notes}</Markdown>
                </Part>
            )}
            {decisions.so_far.length > 0 && (
                <Part title="Decisions so far">
                    <Decisions
                        decisions={decisions.so_far}
                        line={(decision) => decision.gist}
                        action={(decision) =>
                            wayfinding ? <DecisionAction decision={decision} action="reopen" label="Reopen" /> : null
                        }
                    />
                </Part>
            )}
            {decisions.frontier.length > 0 && (
                <Part title="Frontier">
                    <Decisions
                        decisions={decisions.frontier}
                        line={frontierLine}
                        action={(decision) =>
                            wayfinding && decision.hitl && decision.state === 'open' ? (
                                <DecisionAction decision={decision} action="start" label="Start" />
                            ) : null
                        }
                    />
                </Part>
            )}
            {decisions.blocked.length > 0 && (
                <Part title="Blocked">
                    <Decisions
                        decisions={decisions.blocked}
                        line={(decision) => `Waiting on ${decision.waits_on.join(', ')}`}
                    />
                </Part>
            )}
            {map.fog.length > 0 && (
                <Part title="Not yet specified">
                    <List items={map.fog} />
                </Part>
            )}
            {map.out_of_scope.length > 0 && (
                <Part title="Out of scope">
                    <List items={map.out_of_scope} />
                </Part>
            )}
            {decisions.ruled_out.length > 0 && (
                <Part title="Ruled out">
                    <Decisions
                        decisions={decisions.ruled_out}
                        line={(decision) =>
                            `${decision.state === 'invalidated' ? 'Invalidated' : 'Out of scope'}: ${decision.reason ?? ''}`
                        }
                    />
                </Part>
            )}
            {map.ended_at === null && map.state === 'handing_off' && (
                <p className="text-sm text-muted-foreground">
                    Every Decision is settled and no Fog is left. The hand-off Session is cutting the Map into Efforts.
                </p>
            )}
            {map.destination === null && map.state === 'charting' && (
                <p className="text-sm text-muted-foreground">
                    The Charting Session grills you on the Destination first, then charts the Decisions on the way
                    there.
                </p>
            )}
        </>
    );
}

/** The Map as its Charting Session drafted it, for the user to approve or send back. */
function Drafted({ charted }: { charted: MapDraftPayload }) {
    return (
        <>
            <Part title="Destination">
                <Markdown className="text-sm">{charted.destination}</Markdown>
            </Part>
            {charted.notes !== null && (
                <Part title="Notes">
                    <Markdown className="text-sm">{charted.notes}</Markdown>
                </Part>
            )}
            <Part title="Decisions">
                <ul className="-mx-2 flex flex-col">
                    {charted.decisions.map((decision) => {
                        const blockers = decision.blocked_by
                            .map((position) => charted.decisions[position - 1]?.title)
                            .filter((title) => title !== undefined);

                        return (
                            <li key={decision.title}>
                                <details className="group">
                                    <summary className="flex cursor-pointer list-none flex-col gap-0.5 rounded-md px-2 py-1.5 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                                        <span className="text-sm font-medium">{decision.title}</span>
                                        <KindLine kind={decision.kind} hitl={decision.hitl}>
                                            {blockers.length > 0 && <span>Blocked by {blockers.join(', ')}</span>}
                                        </KindLine>
                                    </summary>
                                    <Markdown className="px-2 pt-1 pb-2 text-sm">{decision.question}</Markdown>
                                </details>
                            </li>
                        );
                    })}
                </ul>
            </Part>
            {charted.fog.length > 0 && (
                <Part title="Not yet specified">
                    <List items={charted.fog} />
                </Part>
            )}
            {charted.out_of_scope.length > 0 && (
                <Part title="Out of scope">
                    <List items={charted.out_of_scope} />
                </Part>
            )}
        </>
    );
}

/** The Efforts the hand-off proposes, each with its Route, the Decisions it rests on and its blockers. */
function DraftedEfforts({ drafted }: { drafted: EffortsDraftPayload }) {
    if (drafted.efforts.length === 0) {
        return (
            <p className="text-sm text-muted-foreground">
                The Map hands off no Efforts: its Destination was a decision, not something to build.
            </p>
        );
    }

    return (
        <Part title="Efforts">
            <ul className="-mx-2 flex flex-col">
                {drafted.efforts.map((effort) => {
                    const blockers = effort.blocked_by
                        .map((position) => drafted.efforts[position - 1]?.title)
                        .filter((title) => title !== undefined);

                    return (
                        <li key={effort.title}>
                            <details className="group">
                                <summary className="flex cursor-pointer list-none flex-col gap-0.5 rounded-md px-2 py-1.5 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
                                    <span className="text-sm font-medium">{effort.title}</span>
                                    <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                                        <span>{routeLabels[effort.route]}</span>
                                        {blockers.length > 0 && <span>Blocked by {blockers.join(', ')}</span>}
                                    </span>
                                </summary>
                                <div className="flex flex-col gap-2 px-2 pt-1 pb-2">
                                    <Markdown className="text-sm">{effort.idea}</Markdown>
                                    {effort.decisions.length > 0 && (
                                        <p className="text-xs text-muted-foreground">
                                            Rests on {effort.decisions.join(', ')}
                                        </p>
                                    )}
                                </div>
                            </details>
                        </li>
                    );
                })}
            </ul>
        </Part>
    );
}

/** A Draft in front of the user, or sent back and being reworked, with the Drafts before it. */
function DraftPanel({ drafts, what, children }: { drafts: Draft[]; what: string; children: ReactNode }) {
    const latest = drafts[0];

    return (
        <PanelColumn footer={latest.status === 'pending' ? <DraftDecision draft={latest} /> : undefined}>
            <DraftStatusLine draft={latest} />
            {latest.status === 'changes_requested' && (
                <div className="flex flex-col gap-2">
                    <DraftFeedback draft={latest} />
                    <p className="text-xs text-muted-foreground">
                        Claude Code is reworking the {what} and will submit a new Draft.
                    </p>
                </div>
            )}
            {children}
            <EarlierDrafts drafts={drafts.slice(1)} />
        </PanelColumn>
    );
}

/** The latest of the Map's Drafts of this kind, unless it was approved. */
function undecided(drafts: Draft[], kind: Draft['kind']): Draft | null {
    const latest = drafts.find((draft) => draft.kind === kind);

    return latest === undefined || latest.status === 'approved' ? null : latest;
}

/**
 * The Map's side: its drafted chart while Charting has one in front of the user, the drafted Efforts
 * while Handing off has them, and the charted Map otherwise.
 */
function Overview({ map, decisions, drafts, efforts }: Pick<ShowProps, 'map' | 'decisions' | 'drafts' | 'efforts'>) {
    const latest = undecided(drafts, map.state === 'handing_off' ? 'efforts' : 'map');
    const ofKind = drafts.filter((draft) => draft.kind === latest?.kind);
    const charted = map.state === 'charting' && latest !== null ? mapPayload(latest) : null;
    const proposed = map.state === 'handing_off' && latest !== null ? effortsPayload(latest) : null;

    if (charted !== null) {
        return (
            <DraftPanel drafts={ofKind} what="Map">
                <Drafted charted={charted} />
            </DraftPanel>
        );
    }

    if (proposed !== null) {
        return (
            <DraftPanel drafts={ofKind} what="Efforts">
                <DraftedEfforts drafted={proposed} />
            </DraftPanel>
        );
    }

    return (
        <PanelColumn>
            <Charted map={map} decisions={decisions} efforts={efforts} />
        </PanelColumn>
    );
}

export default function Show({ map, project, claude, decisions, drafts, efforts, sessions }: ShowProps) {
    const [ending, setEnding] = useState(false);
    const menuButton = useRef<HTMLButtonElement>(null);
    const over = map.ended_at !== null || map.state === 'done';

    return (
        <>
            <Head title={map.title} />
            <PageHeader
                title={map.title}
                crumbs={[{ label: project.name, href: `/projects/${project.id}` }]}
                meta={
                    <span
                        className="hidden max-w-64 shrink-0 truncate font-mono text-xs text-muted-foreground md:inline"
                        title={`Branch ${map.branch}`}
                    >
                        {map.branch}
                    </span>
                }
            >
                {!over && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button ref={menuButton} variant="ghost" size="icon-sm" aria-label="Map actions">
                                <Ellipsis />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem
                                variant="destructive"
                                disabled={map.busy !== null}
                                onSelect={() => setEnding(true)}
                            >
                                End Map…
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </PageHeader>

            <div className="flex min-h-11 shrink-0 items-center gap-3 border-b px-3 py-1.5">
                <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium">
                    {map.ended_at !== null ? 'Ended' : mapStateLabels[map.state]}
                </span>
                {map.pr_url !== null && (
                    <a
                        href={map.pr_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-muted-foreground underline underline-offset-3 hover:text-foreground"
                    >
                        Pull request #{map.pr_number}
                    </a>
                )}
                {map.issue_url !== null && <IssueLink href={map.issue_url} number={map.issue_number} />}
            </div>

            {map.ended_at !== null && (
                <div
                    role="status"
                    className="flex min-h-8 shrink-0 items-center gap-2 border-b bg-muted/40 px-4 py-1.5 text-xs"
                >
                    <CircleSlash aria-hidden="true" className="size-3.5" />
                    This Map was ended while {mapStateLabels[map.state]}. Its Sessions can still be read.
                </div>
            )}

            {map.busy !== null && (
                <div
                    role="status"
                    className="flex min-h-8 shrink-0 items-center gap-2 border-b bg-muted/40 px-4 py-1.5 text-xs"
                >
                    <Spinner aria-hidden="true" role="presentation" aria-label={undefined} className="size-3.5" />
                    {map.busy}
                </div>
            )}

            {map.fast_forward_failed !== null && (
                <FastForwardFailed
                    landed="The Map's documents landed."
                    baseBranch={project.base_branch}
                    reason={map.fast_forward_failed}
                    projectId={project.id}
                    className="shrink-0 border-b px-4 py-1.5"
                />
            )}

            {map.error !== null && (
                <StepFailedBanner
                    error={map.error}
                    dismissUrl={`/maps/${map.id}/error`}
                    projectId={project.id}
                    subject="Map"
                    name={map.title}
                    whereItIs={`The Map is ${mapStateLabels[map.state]}, in the Project ${project.name}.`}
                />
            )}

            <div className="flex min-h-0 flex-1 flex-col">
                <SplitPanel
                    asideLabel="Map"
                    aside={<Overview map={map} decisions={decisions} drafts={drafts} efforts={efforts} />}
                    session={
                        <SessionPane
                            sessions={sessionsOfKind(sessions, 'chart', 'decision', 'hand_off')}
                            claude={claude}
                            empty="The Charting Session, where you and Claude Code chart the Map, has not started yet."
                        />
                    }
                />
            </div>

            <ConfirmDialog
                open={ending}
                onOpenChange={setEnding}
                title="End this Map?"
                description={`Its Sessions end, and its Worktree and branch are removed, together with anything uncommitted or unmerged in them.${project.tracker === 'github' ? ' On GitHub, its issues are closed.' : ''} The Transcripts stay readable.`}
                confirmLabel="End Map"
                destructive
                returnFocusTo={menuButton}
                onConfirm={() => router.delete(`/maps/${map.id}`, { preserveScroll: true })}
            />
        </>
    );
}
