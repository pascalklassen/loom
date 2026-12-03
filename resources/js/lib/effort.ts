import type {
    Bump,
    Draft,
    DraftTicket,
    EffortSession,
    GateRun,
    SessionKind,
    SpecDraftPayload,
    TicketsDraftPayload,
} from '@/types';

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function isStrings(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isBump(value: unknown): value is Bump {
    return value === 'none' || value === 'patch' || value === 'minor' || value === 'major';
}

/** A Draft's payload is untyped JSON: read it only when it has the shape its kind promises. */
export function specPayload(draft: Draft): SpecDraftPayload | null {
    const payload = draft.payload;
    return draft.kind === 'spec' &&
        isRecord(payload) &&
        typeof payload.title === 'string' &&
        typeof payload.body === 'string'
        ? {
              title: payload.title,
              body: payload.body,
              bump: isBump(payload.bump) ? payload.bump : null,
              bump_reason: typeof payload.bump_reason === 'string' ? payload.bump_reason : null,
          }
        : null;
}

function isDraftTicket(value: unknown): value is DraftTicket {
    return (
        isRecord(value) &&
        typeof value.title === 'string' &&
        typeof value.what_to_build === 'string' &&
        isStrings(value.acceptance_criteria) &&
        Array.isArray(value.blocked_by) &&
        value.blocked_by.every((position) => typeof position === 'number')
    );
}

export function ticketsPayload(draft: Draft): TicketsDraftPayload | null {
    const payload = draft.payload;
    return draft.kind === 'tickets' &&
        isRecord(payload) &&
        Array.isArray(payload.tickets) &&
        payload.tickets.every(isDraftTicket)
        ? { tickets: payload.tickets }
        : null;
}

/** The Sessions of the given kinds, most recently started first. */
export function sessionsOfKind(sessions: EffortSession[], ...kinds: SessionKind[]): EffortSession[] {
    return sessions.filter((session) => kinds.includes(session.kind)).sort((a, b) => b.id - a.id);
}

/** The most recent run of each Gate, in the order the runs list gives them (newest first). */
export function latestRuns(runs: GateRun[], trigger: GateRun['trigger'], ticketId: number | null = null): GateRun[] {
    const seen = new Set<string>();

    return runs.filter((run) => {
        if (run.trigger !== trigger || run.ticket_id !== ticketId || seen.has(run.name)) {
            return false;
        }
        seen.add(run.name);
        return true;
    });
}

/** For each position, the positions of the Tickets it blocks: the reverse of `blocked_by`. */
export function blocksByPosition(tickets: { position: number; blocked_by: number[] }[]): Map<number, number[]> {
    const blocks = new Map<number, number[]>();

    for (const ticket of tickets) {
        for (const blocker of ticket.blocked_by) {
            blocks.set(blocker, [...(blocks.get(blocker) ?? []), ticket.position]);
        }
    }

    return blocks;
}
