import type {
    Bump,
    DeepeningStrength,
    IssueCategory,
    IssueState,
    IssueTarget,
    DecisionKind,
    DraftStatus,
    MapState,
    GateStatus,
    PermissionMode,
    SessionKind,
    SessionState,
    ReleaseState,
    Route,
    Stage,
    TicketState,
} from '@/types';

export const sessionStateLabels: Record<SessionState, string> = {
    working: 'Working',
    needs_you: 'Needs you',
    idle: 'Idle',
    interrupted: 'Interrupted',
    ended: 'Ended',
};

export const sessionKindLabels: Record<SessionKind, string> = {
    chat: 'Chat',
    grill: 'Grill',
    tickets: 'Tickets',
    implement: 'Implement',
    review: 'Review',
    fix: 'Fix',
    pr: 'Pull request',
    chart: 'Charting',
    decision: 'Decision',
    hand_off: 'Hand off',
    diagnose: 'Diagnose',
    triage: 'Triage',
    retro: 'Retro',
};

export const permissionModes: { value: PermissionMode; label: string; hint: string }[] = [
    { value: 'default', label: 'Ask', hint: 'Claude Code asks before it edits files or runs commands' },
    { value: 'acceptEdits', label: 'Accept edits', hint: 'File edits go through; commands still ask' },
    { value: 'plan', label: 'Plan', hint: 'Claude Code reads and plans, and changes nothing' },
    { value: 'auto', label: 'Auto', hint: 'Claude Code decides what is safe to run without asking' },
];

export const stageLabels: Record<Stage, string> = {
    diagnose: 'Diagnose',
    grill: 'Grill',
    spec: 'Spec',
    tickets: 'Tickets',
    implement: 'Implement',
    review: 'Review',
    gates: 'Gates',
    merge: 'Merge',
    done: 'Done',
};

/** Where an Effort stands in a list: Ended, Blocked before its first Stage, or its Stage. */
export function effortStanding(effort: { stage: Stage; ended: boolean; blocked: boolean }): string {
    if (effort.ended) {
        return 'Ended';
    }

    return effort.blocked ? 'Blocked' : stageLabels[effort.stage];
}

export const routeLabels: Record<Route, string> = {
    full: 'Full',
    quick: 'Quick',
    bug: 'Bug',
};

export const mapStateLabels: Record<MapState, string> = {
    charting: 'Charting',
    wayfinding: 'Wayfinding',
    handing_off: 'Handing off',
    done: 'Done',
};

export const decisionKindLabels: Record<DecisionKind, string> = {
    research: 'Research',
    prototype: 'Prototype',
    grilling: 'Grilling',
    task: 'Task',
};

export const ticketStateLabels: Record<TicketState, string> = {
    pending: 'Pending',
    running: 'Running',
    checking: 'Checking',
    stuck: 'Stuck',
    done: 'Done',
};

export const draftStatusLabels: Record<DraftStatus, string> = {
    pending: 'Awaiting your approval',
    approved: 'Approved',
    changes_requested: 'Changes requested',
    superseded: 'Superseded',
};

export const gateStatusLabels: Record<GateStatus, string> = {
    running: 'Running',
    passed: 'Passed',
    failed: 'Failed',
    errored: 'Errored',
};

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
];

/** "3 hours ago", "yesterday", "just now". */
export function timeAgo(iso: string, now: number = Date.now()): string {
    const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
    if (Number.isNaN(seconds)) {
        return '';
    }

    for (const [unit, size] of units) {
        if (Math.abs(seconds) >= size) {
            return relative.format(Math.trunc(seconds / size), unit);
        }
    }

    return 'just now';
}

/** "850 ms", "12 s", "3 min 20 s". */
export function formatDuration(milliseconds: number): string {
    if (milliseconds < 1000) {
        return `${Math.round(milliseconds)} ms`;
    }

    const seconds = Math.round(milliseconds / 1000);
    if (seconds < 60) {
        return `${seconds} s`;
    }

    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

export function formatCost(usd: number): string {
    return `$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)}`;
}

export function plural(count: number, singular: string, pluralForm: string = `${singular}s`): string {
    return `${count} ${count === 1 ? singular : pluralForm}`;
}

export const bumps: { value: Bump; label: string; hint: string }[] = [
    { value: 'major', label: 'Major', hint: 'A breaking change' },
    { value: 'minor', label: 'Minor', hint: 'A new feature' },
    { value: 'patch', label: 'Patch', hint: 'A fix' },
    { value: 'none', label: 'None', hint: 'Docs, tests or tooling: the Version stays' },
];

export const bumpLabels: Record<Bump, string> = { major: 'Major', minor: 'Minor', patch: 'Patch', none: 'None' };

export const releaseStateLabels: Record<ReleaseState, string> = {
    draft: 'Draft',
    gating: 'Gating',
    publishing: 'Publishing',
    published: 'Published',
    failed: 'Failed',
    ended: 'Ended',
};

export const issueCategoryLabels: Record<IssueCategory, string> = { bug: 'Bug', enhancement: 'Enhancement' };

export const issueTargetLabels: Record<IssueTarget, string> = { project: 'This Project', loom: 'Loom' };

export const deepeningStrengthLabels: Record<DeepeningStrength, string> = {
    strong: 'Strong',
    worth_exploring: 'Worth exploring',
    speculative: 'Speculative',
};

export const issueStateLabels: Record<IssueState, string> = {
    'needs-triage': 'Needs triage',
    'needs-info': 'Needs info',
    'ready-for-agent': 'Ready for an Effort',
    'ready-for-human': 'Ready for you',
    wontfix: "Won't fix",
};
