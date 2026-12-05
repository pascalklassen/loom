import { Head, router } from '@inertiajs/react';
import { CircleAlert, CircleSlash, Ellipsis } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PanelColumn, SessionPane, SplitPanel } from '@/components/effort/SessionPane';
import { Markdown } from '@/components/Markdown';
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
import { mapStateLabels } from '@/lib/labels';
import type { ClaudeInfo, EffortSession, MapState } from '@/types';

type ShowProps = {
    map: {
        id: number;
        title: string;
        idea: string;
        branch: string;
        state: MapState;
        busy: string | null;
        error: string | null;
        ended_at: string | null;
        /** Where the Map leads, once Charting has named it. */
        destination: string | null;
        notes: string | null;
        /** What is not yet specified. */
        fog: string[];
        out_of_scope: string[];
    };
    project: { id: number; name: string; folder: boolean };
    claude: ClaudeInfo;
    sessions: EffortSession[];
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

/** The Map at low resolution: what it set out from, and what Charting has fixed so far. */
function Overview({ map }: Pick<ShowProps, 'map'>) {
    return (
        <PanelColumn>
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
            {map.destination === null && map.state === 'charting' && (
                <p className="text-sm text-muted-foreground">
                    The Charting Session grills you on the Destination first, then charts the Decisions on the way
                    there.
                </p>
            )}
        </PanelColumn>
    );
}

export default function Show({ map, project, claude, sessions }: ShowProps) {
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

            {map.error !== null && (
                <div
                    role="alert"
                    className="flex shrink-0 items-start gap-2 border-b border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive"
                >
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <p className="font-medium">The last step failed</p>
                        <p className="wrap-break-word whitespace-pre-wrap">{map.error}</p>
                    </div>
                </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col">
                <SplitPanel
                    asideLabel="Map"
                    aside={<Overview map={map} />}
                    session={
                        <SessionPane
                            sessions={sessionsOfKind(sessions, 'chart')}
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
                description="Its Sessions end, and its Worktree and branch are removed, together with anything uncommitted or unmerged in them. The Transcripts stay readable."
                confirmLabel="End Map"
                destructive
                returnFocusTo={menuButton}
                onConfirm={() => router.delete(`/maps/${map.id}`, { preserveScroll: true })}
            />
        </>
    );
}
