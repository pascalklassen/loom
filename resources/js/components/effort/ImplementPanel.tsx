import { Link, usePage } from '@inertiajs/react';
import { GateRunItem } from '@/components/effort/GateRuns';
import { EmptyPane } from '@/components/effort/SessionPane';
import { positions } from '@/components/effort/TicketOutline';
import { TicketSize } from '@/components/effort/TicketSize';
import { attentionText, SessionStateIcon } from '@/components/SessionStateBadge';
import { latestRuns } from '@/lib/effort';
import { sessionStateLabels, ticketStateLabels } from '@/lib/labels';
import { resetTime, windowLabel } from '@/lib/usage';
import { cn } from '@/lib/utils';
import type { EffortPageProps, EffortSession, GateRun, SharedProps, Ticket, TicketState } from '@/types';

const columns: { state: TicketState; hint: string }[] = [
    { state: 'pending', hint: 'Waiting for a free Session or for the Tickets that block them' },
    { state: 'running', hint: 'Claude Code is building these' },
    { state: 'checking', hint: 'Loom is running the Ticket Gates' },
    { state: 'stuck', hint: 'Needs you' },
    { state: 'done', hint: 'Merged into the Effort’s branch' },
];

function TicketCard({
    ticket,
    session,
    runs,
}: {
    ticket: Ticket;
    session: EffortSession | undefined;
    runs: GateRun[];
}) {
    return (
        <li className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm">
            <div className="flex items-baseline gap-2">
                <span className="shrink-0 font-mono text-xs text-muted-foreground">#{ticket.position}</span>
                <span className="min-w-0 flex-1 font-medium wrap-break-word">{ticket.title}</span>
            </div>

            <TicketSize size={ticket.size} estimate={ticket.state === 'done' ? null : ticket.estimate} />

            {(ticket.issue_number !== null || ticket.blocked_by.length > 0) && (
                <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {ticket.issue_number !== null && <span>Issue #{ticket.issue_number}</span>}
                    {ticket.blocked_by.length > 0 && <span>Blocked by {positions(ticket.blocked_by)}</span>}
                </p>
            )}

            {ticket.summary && (
                <p
                    className={cn(
                        'text-xs wrap-break-word whitespace-pre-wrap',
                        ticket.state === 'stuck' ? attentionText : 'text-muted-foreground',
                    )}
                >
                    {ticket.summary}
                </p>
            )}

            {runs.length > 0 && (
                <div className="flex flex-col border-t pt-1.5">
                    <p className="sr-only">Ticket Gates</p>
                    {runs.map((run) => (
                        <GateRunItem key={run.id} run={run} dense />
                    ))}
                </div>
            )}

            {ticket.session_id !== null && (
                <Link
                    href={`/sessions/${ticket.session_id}`}
                    className="flex w-fit items-center gap-1.5 rounded-sm text-xs font-medium underline-offset-3 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                    {session && <SessionStateIcon state={session.state} className="size-3" />}
                    Open Session
                    {session && (
                        <span className="font-normal text-muted-foreground">· {sessionStateLabels[session.state]}</span>
                    )}
                </Link>
            )}
        </li>
    );
}

/** The Tickets of an Effort as a board, one column per state. */
export function ImplementPanel({ tickets, sessions, gate_runs }: EffortPageProps) {
    const { usage } = usePage<SharedProps>().props;

    if (tickets.length === 0) {
        return (
            <EmptyPane title="No Tickets to build">
                Tickets appear here once the Tickets Draft is approved. Look back at the Tickets Stage to see where it
                stands.
            </EmptyPane>
        );
    }

    const ordered = [...tickets].sort((a, b) => a.position - b.position);
    const reached = usage?.on_credits ? undefined : usage?.windows.find((window) => window.reached);
    const waiting = ordered.some((ticket) => ticket.state === 'pending');

    return (
        <div className="relative flex min-h-0 flex-1 flex-col overflow-auto">
            {reached !== undefined && waiting && (
                <p role="status" className={cn('border-b px-4 py-2 text-sm', attentionText)}>
                    The {windowLabel(reached)} is used up, so Loom starts no new Tickets until it resets
                    {resetTime(reached.resets_at) ? ` at ${resetTime(reached.resets_at)}` : ''}.
                </p>
            )}
            <div className="grid flex-1 auto-cols-[minmax(13rem,1fr)] grid-flow-col gap-3 p-4">
                {columns.map(({ state, hint }) => {
                    const inColumn = ordered.filter((ticket) => ticket.state === state);
                    const headingId = `tickets-${state}`;

                    return (
                        <section
                            key={state}
                            aria-labelledby={headingId}
                            className="flex min-w-0 flex-col gap-2 rounded-xl bg-muted/40 p-2"
                        >
                            <div className="flex flex-col gap-0.5 px-1.5 pt-1">
                                <h2
                                    id={headingId}
                                    className={cn(
                                        'flex items-center gap-2 text-xs font-medium',
                                        state === 'stuck' && inColumn.length > 0 && attentionText,
                                    )}
                                >
                                    {ticketStateLabels[state]}
                                    <span className="font-normal text-muted-foreground tabular-nums">
                                        {inColumn.length}
                                    </span>
                                </h2>
                                <p className="text-[0.6875rem] text-muted-foreground">{hint}</p>
                            </div>
                            <ul className="flex flex-col gap-2">
                                {inColumn.map((ticket) => (
                                    <TicketCard
                                        key={ticket.id}
                                        ticket={ticket}
                                        session={sessions.find((session) => session.id === ticket.session_id)}
                                        runs={latestRuns(gate_runs, 'ticket', ticket.id)}
                                    />
                                ))}
                            </ul>
                        </section>
                    );
                })}
            </div>
        </div>
    );
}
