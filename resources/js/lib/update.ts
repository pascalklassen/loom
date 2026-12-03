import { plural } from './labels.ts';
import type { UnderWay } from '../types/index.ts';

/** What an Update still waits for, such as "2 Sessions and 1 Gate", or null when nothing. */
export function underWayText(underWay: UnderWay): string | null {
    const parts = [
        underWay.sessions > 0 ? plural(underWay.sessions, 'Session') : null,
        underWay.gates > 0 ? plural(underWay.gates, 'Gate') : null,
        underWay.releases > 0 ? plural(underWay.releases, 'Release') : null,
    ].filter((part) => part !== null);

    if (parts.length < 2) {
        return parts[0] ?? null;
    }

    return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}
