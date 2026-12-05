import { DraftDecision, DraftFeedback, DraftStatusLine, EarlierDrafts } from '@/components/effort/DraftDecision';
import { EmptyPane, PanelColumn, quietLink, SessionPane, SplitPanel } from '@/components/effort/SessionPane';
import { usePage } from '@inertiajs/react';
import { cn } from '@/lib/utils';
import { TicketOutline } from '@/components/effort/TicketOutline';
import { TicketSize } from '@/components/effort/TicketSize';
import { blocksByPosition, sessionsOfKind, ticketsPayload } from '@/lib/effort';
import { plural, ticketStateLabels } from '@/lib/labels';
import { totalEstimateText } from '@/lib/usage';
import type { EffortPageProps, SharedProps } from '@/types';

function TicketsAside({ drafts, tickets }: Pick<EffortPageProps, 'drafts' | 'tickets'>) {
    const { usage } = usePage<SharedProps>().props;
    const ticketDrafts = drafts.filter((draft) => draft.kind === 'tickets');
    const latest = ticketDrafts[0];

    // Approved: the Tickets themselves, with the issues they were published as.
    if (tickets.length > 0 && (latest === undefined || latest.status === 'approved')) {
        const ordered = [...tickets].sort((a, b) => a.position - b.position);
        const blocks = blocksByPosition(ordered);
        const total = totalEstimateText(
            ordered.map((ticket) => ticket.estimate),
            usage,
        );

        return (
            <PanelColumn>
                <div className="flex flex-col gap-2">
                    {latest !== undefined && <DraftStatusLine draft={latest} />}
                    <h2 className="text-lg font-semibold tracking-tight">{plural(ordered.length, 'Ticket')}</h2>
                    {total !== null && <p className="text-sm text-muted-foreground">{total}</p>}
                </div>
                <ol className="divide-y rounded-xl border">
                    {ordered.map((ticket) => (
                        <li key={ticket.id}>
                            <TicketOutline
                                position={ticket.position}
                                title={ticket.title}
                                whatToBuild={ticket.what_to_build}
                                acceptanceCriteria={ticket.acceptance_criteria}
                                blockedBy={ticket.blocked_by}
                                blocks={blocks.get(ticket.position) ?? []}
                                published={<Published issueUrl={ticket.issue_url} path={ticket.path} />}
                                trailing={
                                    <>
                                        <TicketSize size={ticket.size} estimate={ticket.estimate} />
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                            {ticket.issue_number === null ? '' : `Issue #${ticket.issue_number} · `}
                                            {ticketStateLabels[ticket.state]}
                                        </span>
                                    </>
                                }
                            />
                        </li>
                    ))}
                </ol>
                <EarlierDrafts drafts={ticketDrafts.slice(1)} />
            </PanelColumn>
        );
    }

    const drafted = latest === undefined ? null : ticketsPayload(latest);

    if (latest === undefined || drafted === null) {
        return (
            <EmptyPane title="No Tickets yet">
                Claude Code breaks the Spec into Tickets and submits them here for you to approve.
            </EmptyPane>
        );
    }

    const positioned = drafted.tickets.map((ticket, index) => ({ ...ticket, position: index + 1 }));
    const blocks = blocksByPosition(positioned);

    return (
        <PanelColumn footer={latest.status === 'pending' ? <DraftDecision draft={latest} /> : undefined}>
            <div className="flex flex-col gap-2">
                <DraftStatusLine draft={latest} />
                <h2 className="text-lg font-semibold tracking-tight">{plural(positioned.length, 'Ticket')} drafted</h2>
                <p className="text-sm text-muted-foreground">
                    Each Ticket is built in its own Session. A Ticket waits for the Tickets that block it.
                </p>
            </div>
            {latest.status === 'changes_requested' && (
                <div className="flex flex-col gap-2">
                    <DraftFeedback draft={latest} />
                    <p className="text-xs text-muted-foreground">
                        Claude Code is revising the Tickets and will submit them again.
                    </p>
                </div>
            )}
            <ol className="divide-y rounded-xl border">
                {positioned.map((ticket) => (
                    <li key={ticket.position}>
                        <TicketOutline
                            position={ticket.position}
                            title={ticket.title}
                            whatToBuild={ticket.what_to_build}
                            acceptanceCriteria={ticket.acceptance_criteria}
                            blockedBy={ticket.blocked_by}
                            blocks={blocks.get(ticket.position) ?? []}
                            trailing={<TicketSize size={ticket.size} />}
                        />
                    </li>
                ))}
            </ol>
            <EarlierDrafts drafts={ticketDrafts.slice(1)} />
        </PanelColumn>
    );
}

export function TicketsPanel({ drafts, tickets, sessions, claude }: EffortPageProps) {
    return (
        <SplitPanel
            asideLabel="Tickets"
            session={
                <SessionPane
                    sessions={sessionsOfKind(sessions, 'tickets')}
                    claude={claude}
                    empty="The Session that breaks the Spec into Tickets has not started yet."
                />
            }
            aside={<TicketsAside drafts={drafts} tickets={tickets} />}
        />
    );
}

/** Where the Tracker published a Ticket: a link to its issue, or its file's path. */
function Published({ issueUrl, path }: { issueUrl: string | null; path: string | null }) {
    if (issueUrl !== null) {
        return (
            <a href={issueUrl} target="_blank" rel="noreferrer noopener" className={cn(quietLink, 'w-fit text-xs')}>
                Published as an issue
            </a>
        );
    }

    if (path !== null) {
        return (
            <p className="text-xs text-muted-foreground">
                Published as <code className="font-mono wrap-break-word">{path}</code>
            </p>
        );
    }

    return null;
}
