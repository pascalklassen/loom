import { Head, router } from '@inertiajs/react';
import { Ellipsis, PanelRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { ChangesSheet } from '@/components/changes/ChangesSheet';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CommitButton, UnpublishedAlert } from '@/components/session/CommitDialog';
import { PageHeader, type Crumb } from '@/components/PageHeader';
import { SessionSidePanel, SessionSidePanelSheet } from '@/components/session/SessionSidePanel';
import { SessionView } from '@/components/session/SessionView';
import { ProposedIssues } from '@/components/session/ProposedIssues';
import { TriageOutcome } from '@/components/session/TriageOutcome';
import { SessionStateBadge } from '@/components/SessionStateBadge';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useMediaQuery } from '@/hooks/use-media-query';
import { usePreference } from '@/hooks/use-stored-state';
import { sessionKindLabels } from '@/lib/labels';
import type {
    ClaudeInfo,
    CommitSummary,
    SessionChanges,
    SessionDetails,
    SessionRetro,
    SessionSummary,
    SessionTriage,
} from '@/types';

type ShowProps = {
    session: SessionSummary;
    project: { id: number; name: string } | null;
    effort: { id: number; title: string } | null;
    map: { id: number; title: string } | null;
    /** The Triage a Triage Session works on. */
    triage: SessionTriage | null;
    /** The Retro a Retro Session is. */
    retro: SessionRetro | null;
    details: SessionDetails;
    changes: SessionChanges;
    /** Where the Chat's Project stands for a Commit; null for a Chat with nothing to commit to. */
    commit: CommitSummary;
    claude: ClaudeInfo;
};

export default function Show({
    session,
    project,
    effort,
    map,
    triage,
    retro,
    details,
    changes,
    commit,
    claude,
}: ShowProps) {
    const [ending, setEnding] = useState(false);
    const menuButton = useRef<HTMLButtonElement>(null);
    const wide = useMediaQuery('(min-width: 1024px)', true);
    const [panel, setPanel] = usePreference('session-panel', 'open');
    const [sheetOpen, setSheetOpen] = useState(false);
    const panelShown = wide ? panel === 'open' : sheetOpen;
    const togglePanel = () => (wide ? setPanel(panel === 'open' ? 'closed' : 'open') : setSheetOpen(!sheetOpen));
    const [changesOpen, setChangesOpen] = useState(false);
    const [changesFile, setChangesFile] = useState<string | null>(null);
    const openFile = (path: string) => {
        setSheetOpen(false);
        setChangesFile(path);
        setChangesOpen(true);
    };

    const crumbs: Crumb[] = [];
    if (project) {
        crumbs.push({ label: project.name, href: `/projects/${project.id}` });
    }
    // A Retro Session belongs to no Effort, but looks back on one.
    const lookedBackOn = effort ?? retro?.effort ?? null;
    if (lookedBackOn) {
        crumbs.push({ label: lookedBackOn.title, href: `/efforts/${lookedBackOn.id}` });
    }
    if (map) {
        crumbs.push({ label: map.title, href: `/maps/${map.id}` });
    }

    return (
        <>
            <Head title={session.title} />
            <PageHeader
                title={session.title}
                crumbs={crumbs}
                meta={
                    <>
                        <SessionStateBadge state={session.state} />
                        {session.kind !== 'chat' && (
                            <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                                {sessionKindLabels[session.kind]} Session
                            </span>
                        )}
                    </>
                }
            >
                {commit !== null && commit.vcs !== null && <CommitButton sessionId={session.id} commit={commit} />}
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={panelShown ? 'Hide details' : 'Show details'}
                    aria-pressed={panelShown}
                    title={panelShown ? 'Hide details' : 'Show details'}
                    onClick={togglePanel}
                >
                    <PanelRight />
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button ref={menuButton} variant="ghost" size="icon-sm" aria-label="Session actions">
                            <Ellipsis />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem
                            variant="destructive"
                            disabled={session.state === 'ended'}
                            onSelect={() => setEnding(true)}
                        >
                            End Session…
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </PageHeader>

            <div className="flex min-h-0 flex-1">
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {commit !== null && <UnpublishedAlert sessionId={session.id} commit={commit} />}
                    {triage !== null && <TriageOutcome triage={triage} />}
                    {retro !== null && <ProposedIssues retro={retro} />}
                    <SessionView session={session} claude={claude} />
                </div>
                {wide && panel === 'open' && (
                    <SessionSidePanel
                        session={session}
                        details={details}
                        changes={changes}
                        claude={claude}
                        onOpenFile={openFile}
                    />
                )}
            </div>
            {!wide && (
                <SessionSidePanelSheet
                    open={sheetOpen}
                    onOpenChange={setSheetOpen}
                    session={session}
                    details={details}
                    changes={changes}
                    claude={claude}
                    onOpenFile={openFile}
                />
            )}
            <ChangesSheet
                open={changesOpen}
                onOpenChange={setChangesOpen}
                title={session.title}
                url={`/sessions/${session.id}/change`}
                file={changesFile}
                reloadKey={changes}
            />

            <ConfirmDialog
                open={ending}
                onOpenChange={setEnding}
                title="End this Session?"
                description="Claude Code stops and the Session can no longer be continued. Its Transcript stays."
                confirmLabel="End Session"
                destructive
                returnFocusTo={menuButton}
                onConfirm={() => router.delete(`/sessions/${session.id}`)}
            />
        </>
    );
}
