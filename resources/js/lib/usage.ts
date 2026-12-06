import type { Usage, UsageEstimate, UsageWindow } from '@/types';

/** From this share of a window on, Loom warns that the Usage limit is close. */
export const warnAt = 80;

export function windowLabel(window: UsageWindow): string {
    switch (window.kind) {
        case 'five_hour':
            return '5-hour window';
        case 'seven_day':
            return 'Weekly limit';
        default: {
            const model = window.kind.replace(/^seven_day_/, '');
            return `${model.charAt(0).toUpperCase()}${model.slice(1)} weekly`;
        }
    }
}

/** When a window resets, in the user's own time: the time of day, with the day when it isn't today. */
export function resetTime(resetsAt: string | null): string | null {
    if (resetsAt === null) {
        return null;
    }

    const at = new Date(resetsAt);
    const sameDay = at.toDateString() === new Date().toDateString();

    return sameDay
        ? at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
        : at.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

const shortWindow = (kind: string) => (kind === 'five_hour' ? '5h' : 'week');

function range(low: number, high: number): string {
    const [from, to] = [Math.round(low), Math.round(high)];

    return from === to ? `~${from}%` : `~${from}–${to}%`;
}

/** The fullest window of a Profile's Usage limit in a few characters, such as "5h 42%". */
export function usageSummary(usage: Usage): string {
    const fullest = [...usage.windows].sort((left, right) => right.used - left.used)[0];

    if (fullest === undefined) {
        return '—';
    }

    return fullest.reached
        ? `${shortWindow(fullest.kind)} used up`
        : `${shortWindow(fullest.kind)} ${Math.round(fullest.used)}%`;
}

/** A Usage estimate as it reads beside a Ticket: "~5–10% of 5h". */
export function estimateText(estimate: UsageEstimate): string {
    return `${range(estimate.low, estimate.high)} of ${shortWindow(estimate.window)}`;
}

/**
 * What the Tickets together are guessed to use, next to what is left of that window. Null until
 * every Ticket has an estimate, since a partial total would read as smaller than it is.
 */
export function totalEstimateText(estimates: (UsageEstimate | null)[], usage: Usage | null | undefined): string | null {
    if (estimates.length === 0 || estimates.some((estimate) => estimate === null)) {
        return null;
    }

    const known = estimates as UsageEstimate[];
    const low = known.reduce((sum, estimate) => sum + estimate.low, 0);
    const high = known.reduce((sum, estimate) => sum + estimate.high, 0);
    const window = usage?.windows.find((candidate) => candidate.kind === known[0].window);
    const label = window === undefined ? 'the window' : `the ${windowLabel(window)}`;
    const left = window === undefined ? '' : ` ${Math.max(0, Math.round(100 - window.used))}% of it is left.`;

    return `Together ${range(low, high)} of ${label}.${left}`;
}
