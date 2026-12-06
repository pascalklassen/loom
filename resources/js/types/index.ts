/**
 * The contract between the Rust backend and this frontend: enums, shared props, page payloads and the
 * live event streams. Types used by one page only live in that page's file.
 */

export type SessionState = 'working' | 'needs_you' | 'idle' | 'interrupted' | 'ended';
export type SessionKind =
    | 'chat'
    | 'grill'
    | 'tickets'
    | 'implement'
    | 'review'
    | 'fix'
    | 'pr'
    | 'chart'
    | 'decision'
    | 'hand_off'
    | 'diagnose'
    | 'triage'
    | 'retro';
export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'auto';
export type Stage = 'diagnose' | 'grill' | 'spec' | 'tickets' | 'implement' | 'review' | 'gates' | 'merge' | 'done';

/** The way an Effort travels, which decides its Stages. */
export type Route = 'full' | 'quick' | 'bug';
/** Where a Map stands: charting its Decisions, resolving them, handing off its Efforts, or done. */
export type MapState = 'charting' | 'wayfinding' | 'handing_off' | 'done';
/** What resolving a Decision takes. */
export type DecisionKind = 'research' | 'prototype' | 'grilling' | 'task';
export type DecisionState = 'open' | 'running' | 'resolved' | 'out_of_scope' | 'invalidated';
export type TicketState = 'pending' | 'running' | 'checking' | 'done' | 'stuck';
export type DraftStatus = 'pending' | 'approved' | 'changes_requested' | 'superseded';
export type GateStatus = 'running' | 'passed' | 'failed' | 'errored';
export type Bump = 'none' | 'patch' | 'minor' | 'major';
export type ReleaseState = 'draft' | 'gating' | 'publishing' | 'published' | 'failed' | 'ended';

/* Shared props */

export type SidebarChat = { id: number; title: string; state: SessionState; project_name: string | null };
export type SidebarEffort = {
    id: number;
    title: string;
    stage: Stage;
    ended: boolean;
    /** Merged through a pull request, and not yet carried by a Release. */
    unreleased: boolean;
    needs_you: boolean;
};
export type SidebarProject = {
    id: number;
    name: string;
    efforts: SidebarEffort[];
    /** How many of its Issues needed triage when Loom last read its Tracker. */
    needs_triage: number;
};

export type SidebarData = {
    chats: SidebarChat[];
    projects: SidebarProject[];
    needs_you: number;
};

/** One window of the Usage limit: `five_hour`, `seven_day`, or a model's own such as `seven_day_fable`. */
export type UsageWindow = { kind: string; used: number; resets_at: string | null; reached: boolean };

export type Usage = { windows: UsageWindow[]; on_credits: boolean };

export type LoginState = 'unknown' | 'logged_in' | 'logged_out' | 'logging_in';

/** What Claude Code last said of a Profile's login, and a login from Loom under way. */
export type Login = {
    state: LoginState;
    email: string | null;
    plan: string | null;
    expires_at: string | null;
    /** The page the user logs in at, while logging in. */
    url: string | null;
    /** Why the last login from Loom failed. */
    failure: string | null;
};

/** A Claude login Claude Code runs under, with the Usage limit and login Loom last heard of for it. */
export type SharedProfile = { id: number; name: string; current: boolean; usage: Usage; login: Login };

/** What would be cut off if Loom installed an Update now: Sessions Working or Needing you, Gates, Releases. */
export type UnderWay = { sessions: number; gates: number; releases: number };

/** A newer Release of Loom itself, downloaded and ready to install. */
export type LoomUpdate = {
    version: string;
    notes: string;
    /** The user asked to install it once nothing is under way. */
    waiting: boolean;
    installing: boolean;
    /** What it waits for, while the user waits. */
    under_way: UnderWay | null;
};

/** Loom's offer to leave Worktrees out of Microsoft Defender's scans, for the Projects not yet asked about. */
export type DefenderOffer = { projects: string[] };

export type SharedProps = {
    name: string;
    /** Whether the page is shown in the desktop app's window or in a browser. */
    shell: 'desktop' | 'browser';
    /** The running Loom's Version, the Update it can install and its Defender offer. A Served Loom has neither. */
    loom: { version: string; served: boolean; update?: LoomUpdate | null; defender?: DefenderOffer | null };
    /** The User every page acts for: the signed-in User, or a Desktop Loom's implicit User. */
    user: { name: string };
    sidebar: SidebarData;
    /** The Current Profile's Usage limit, or null for a served User without a Profile. */
    usage?: Usage | null;
    /**
     * The Current Profile's login. With no Profiles, a Desktop Loom's is the login of the config dir
     * it started with, and a Served Loom's is null.
     */
    login?: Login | null;
    /** Every Profile, for the Profile switcher. */
    profiles?: SharedProfile[];
    errors: Record<string, string>;
};

/** A model Claude Code offers, with the Reasoning levels it supports from least to most. */
export type ClaudeModel = { value: string; label: string; reasoning_levels: string[]; more: boolean };
export type ClaudeCommand = { name: string; description: string };

export type ClaudeInfo = {
    version: string | null;
    models: ClaudeModel[];
    commands: ClaudeCommand[];
};

/* Sessions */

export type SessionSummary = {
    id: number;
    title: string;
    kind: SessionKind;
    state: SessionState;
    permission_mode: PermissionMode;
    model: string | null;
    reasoning_level: string | null;
    cwd: string;
    last_seq: number;
};

/** A Session of an Effort or a Map, with what its side panel shows. */
export type PaneSession = SessionSummary & {
    ticket_id: number | null;
    details: SessionDetails;
    changes: SessionChanges;
};

/** What a Session's side panel tells beyond the Session itself. */
export type SessionDetails = {
    /** The Profile the Session runs under, for good. */
    profile: string | null;
    /** The branch of the Worktree an Effort Session works in. */
    branch: string | null;
};

/** One file of a Session's Change, without its contents. */
export type ChangedFileSummary = {
    path: string;
    status: 'added' | 'modified';
    added: number;
    removed: number;
    /** Too large for Loom to keep: listed as changed, without a diff. */
    too_large: boolean;
};

/** The version control a Project's folder is under. */
export type VersionControl = 'git' | 'svn';

/** Where a Chat's Project stands for a Commit; null for a Chat with nothing to commit to. */
export type CommitSummary = {
    vcs: VersionControl | null;
    /** Why a Commit can't happen now, if it can't. */
    refused: string | null;
    /** Why the Chat's last Commit isn't published yet, until it is. */
    unpublished: string | null;
    /** Whether the remote moved ahead, so a Pull would help. */
    behind: boolean;
} | null;

/** A Session's Change, file by file. */
export type SessionChanges = {
    /** False for a Session recorded before Loom kept Changes. */
    kept: boolean;
    files: ChangedFileSummary[];
};

/* Waiting points */

export type PermissionWaitingPoint = {
    id: number;
    kind: 'permission';
    tool_name: string;
    input: unknown;
    description: string | null;
    can_always_allow: boolean;
};

export type AskedQuestion = {
    question: string;
    header: string;
    multiSelect: boolean;
    options: { label: string; description: string }[];
};

export type QuestionWaitingPoint = { id: number; kind: 'question'; questions: AskedQuestion[] };

export type RoundQuestion = { title: string; body: string; options: string[]; recommendation: string };

export type RoundWaitingPoint = { id: number; kind: 'round'; questions: RoundQuestion[] };

export type DeepeningStrength = 'strong' | 'worth_exploring' | 'speculative';

/** A Deepening opportunity, as an Architecture scan reports it. `before` and `after` are Mermaid sources. */
export type DeepeningOpportunity = {
    title: string;
    files: string[];
    problem: string;
    change: string;
    benefits: string;
    strength: DeepeningStrength;
    adr_conflict: string | null;
    before: string | null;
    after: string | null;
};

/** An Architecture scan's report, waiting for the user's pick. `top` is the 1-based position of its recommendation. */
export type ScanWaitingPoint = { id: number; kind: 'scan'; opportunities: DeepeningOpportunity[]; top: number };

export type WaitingPoint = PermissionWaitingPoint | QuestionWaitingPoint | RoundWaitingPoint | ScanWaitingPoint;

export type WaitingPointOutcome = 'allowed' | 'denied' | 'answered' | 'cancelled';

export type RoundAnswer = { accepted: boolean; answer: string };

export type WaitingPointAnswer =
    | { decision: 'allow' }
    | { decision: 'allow_always' }
    | { decision: 'deny'; message?: string }
    | { decision: 'answer'; answers: Record<string, string> }
    | { decision: 'answer'; round: RoundAnswer[] }
    | { decision: 'none'; message: string }
    | { decision: 'pick'; pick: number };

/* The per-Session event stream */

type Item<Kind extends string, Seq, Data> = { seq: Seq; kind: Kind; data: Data; at: string };

export type NoticeLevel = 'info' | 'warning' | 'error';

/** One hunk of a patch as Claude Code reports it, its lines prefixed with `' '`, `-` or `+`. */
export type PatchHunk = { old_start: number; old_lines: number; new_start: number; new_lines: number; lines: string[] };

/** A file a Ticket's or an Effort's Change touches, as git reports it. */
export type ChangedFile = {
    path: string;
    /** Where a renamed file came from. */
    old_path: string | null;
    status: 'added' | 'modified' | 'deleted' | 'renamed' | 'binary';
    added: number;
    removed: number;
    /** Too large for Loom to keep: only its counts are known. */
    too_large: boolean;
};

export type ChangeTotals = { files: number; added: number; removed: number };

/** One file of a Ticket's or an Effort's Change, with its part of git's patch. */
export type GitChangeFile = ChangedFile & { patch: string };

/** A Ticket's or an Effort's Change, as its sub-resource serves it. */
export type GitChange = { files: GitChangeFile[] };

/** One file of a Session's Change, with what it held before Claude Code's first edit and after its last. */
export type SessionChangeFile = ChangedFile & {
    /** Null for a file Claude Code created, and for one too large to keep. */
    before: string | null;
    /** Null for a file too large to keep. */
    after: string | null;
};

/** A Session's Change, as its sub-resource serves it. */
export type SessionChange = { files: SessionChangeFile[] };

export type Patch = { path: string; hunks: PatchHunk[] };

export type StreamItem =
    | Item<'user', number, { text: string }>
    | Item<'assistant_text', number, { text: string; parent_tool_use_id: string | null }>
    | Item<'thinking', number, { text: string }>
    | Item<'tool_use', number, { id: string; name: string; input: unknown; parent_tool_use_id: string | null }>
    | Item<
          'tool_result',
          number,
          {
              tool_use_id: string;
              content: string;
              is_error: boolean;
              parent_tool_use_id: string | null;
              /** Claude Code's own patch of the file an Edit, MultiEdit or Write changed. */
              patch?: Patch;
              /** The tool changed a file, but its patch was too long for Loom to keep. */
              patch_too_large?: boolean;
          }
      >
    | Item<'waiting_point', number, WaitingPoint>
    | Item<'waiting_point_resolved', number, { id: number; outcome: WaitingPointOutcome; note: string | null }>
    | Item<
          'result',
          number,
          {
              is_error: boolean;
              subtype: string;
              errors: string[];
              duration_ms: number | null;
              cost_usd: number | null;
          }
      >
    /** `login` names the Profile a Notice asks the user to log in to. */
    | Item<'notice', number, { text: string; level: NoticeLevel; login?: number | null }>
    | Item<'delta', null, { text: string }>
    | Item<'state', null, { state: SessionState; permission_mode: PermissionMode }>;

export type StreamItemKind = StreamItem['kind'];

/** One `update` event of `GET /events`. */
export type AppEvent = { topic: 'sessions' | 'efforts' | 'maps' | 'projects' | 'releases' | 'loom'; id: number };

/* Projects and Efforts */

/** Where Loom publishes a Project's Specs and Tickets. */
export type Tracker = 'github' | 'local';

/** How a Project's Efforts reach its Base branch. */
export type MergeVia = 'pull_request' | 'local';

export type Gate = { name: string; kind: string; when: 'ticket' | 'merge' | 'release'; run: string; timeout: string };

export type GateRun = {
    id: number;
    ticket_id: number | null;
    trigger: 'ticket' | 'merge' | 'release';
    name: string;
    command: string;
    status: GateStatus;
    exit_code: number | null;
    output: string;
    started_at: string;
    finished_at: string | null;
};

export type SpecDraftPayload = { title: string; body: string; bump: Bump | null; bump_reason: string | null };

export type DraftTicket = {
    title: string;
    what_to_build: string;
    acceptance_criteria: string[];
    /** 1-based positions of the Tickets blocking this one. */
    blocked_by: number[];
    size?: TicketSize;
};

export type TicketsDraftPayload = { tickets: DraftTicket[] };

export type DraftedDecision = {
    title: string;
    question: string;
    kind: DecisionKind;
    /** Whether it needs the user in the loop, rather than Claude Code alone. */
    hitl: boolean;
    /** 1-based positions of the Decisions blocking this one. */
    blocked_by: number[];
};

export type MapDraftPayload = {
    destination: string;
    notes: string | null;
    fog: string[];
    out_of_scope: string[];
    decisions: DraftedDecision[];
};

/** An Effort a Map's hand-off proposes. */
export type DraftedEffort = {
    title: string;
    idea: string;
    /** The Route the hand-off suggests. */
    route: Route;
    /** The resolved Decisions it rests on, by title. */
    decisions: string[];
    /** 1-based positions of the Efforts that must merge before it can start. */
    blocked_by: number[];
};

export type EffortsDraftPayload = { efforts: DraftedEffort[] };

export type Draft = {
    id: number;
    kind: 'spec' | 'tickets' | 'map' | 'efforts' | 'triage' | 'proposed_issues';
    status: DraftStatus;
    feedback: string | null;
    payload: unknown;
    created_at: string;
};

export type Ticket = {
    id: number;
    position: number;
    title: string;
    what_to_build: string;
    acceptance_criteria: string[];
    /** Positions of the Tickets blocking this one. */
    blocked_by: number[];
    issue_number: number | null;
    /** The issue the GitHub Tracker opened for it. */
    issue_url: string | null;
    /** Where the Local Tracker publishes it, relative to the repository. */
    path: string | null;
    state: TicketState;
    session_id: number | null;
    summary: string | null;
    size: TicketSize | null;
    estimate: UsageEstimate | null;
    /** The size of the Ticket's Change, while its Worktree differs from the Effort's branch. */
    change: ChangeTotals | null;
};

export type TicketSize = 'S' | 'M' | 'L';

/** Loom's guess at a Ticket's share of a window of the Usage limit, in percent. */
export type UsageEstimate = { window: string; low: number; high: number };

export type ReviewFinding = {
    axis: 'standards' | 'spec';
    severity: 'blocker' | 'important' | 'nit';
    title: string;
    detail: string;
    file: string | null;
    line: number | null;
};

export type Effort = {
    id: number;
    title: string;
    idea: string;
    route: Route;
    /** Began with an Architecture scan: a Full Effort whose Grill opens with the scan. */
    architecture: boolean;
    /** The Route the Grill Session recommends for leaving Grill, and why in one line. */
    recommended_route: Route | null;
    route_reason: string | null;
    /** What was agreed and built, when the Effort was built without a Spec. */
    summary: string | null;
    /** The Stages of the Effort's Route, in order, ending in Done. */
    stages: Stage[];
    stage: Stage;
    branch: string;
    /** The Issue of the Project's Tracker the Effort was started from, which closes when it merges. */
    issue_number: number | null;
    issue_url: string | null;
    busy: string | null;
    error: string | null;
    /** Why the checkout's Base branch was left behind after the Effort merged. */
    fast_forward_failed: string | null;
    spec: {
        title: string;
        body: string;
        issue_number: number | null;
        issue_url: string | null;
        /** Where the Local Tracker publishes it, relative to the repository. */
        path: string | null;
    } | null;
    review: { summary: string; findings: ReviewFinding[]; fixed: boolean } | null;
    pr: {
        title: string;
        body: string;
        /** The title and body as one commit message, ready to copy. */
        message: string;
        number: number | null;
        url: string | null;
    } | null;
    next: {
        stage: Stage;
        label: string;
        blocked: string | null;
        /** The model the Stage's new Sessions start at, when moving into it starts any. */
        model: { model: string | null; reasoning_level: string | null } | null;
        /** The other way out of Grill, which switches the Effort's Route. */
        alternative: { stage: Stage; label: string } | null;
    } | null;
    ended_at: string | null;
    /** How far the Effort moves the Version, once its Spec proposed one or the user set it. */
    bump: Bump | null;
    bump_reason: string | null;
    release_id: number | null;
    /** The size of the Effort's Change, once its branch or Worktree differs from the Base branch. */
    change: ChangeTotals | null;
    /** What stops the Effort merging now, by its Project's route, while it is in its Merge Stage. */
    merge_blocked: string | null;
    /** Waiting on the Efforts that block it, before its first Stage: it has no branch, Worktree or Session yet. */
    blocked: boolean;
    blocked_by: ListedEffort[];
    /** Blocked, with each Effort blocking it merged or ended: the user may start it now. */
    startable: boolean;
    /** A line for each Effort that blocked it and was ended without merging. */
    notices: string[];
    /** The Map that handed the Effort off, and the Decisions of it the Effort rests on. */
    map: { id: number; title: string; decisions: { id: number; title: string; gist: string | null }[] } | null;
};

/** An Effort as a list shows it: one a Map handed off, or one blocking another. */
export type ListedEffort = { id: number; title: string; route: Route; stage: Stage; blocked: boolean; ended: boolean };

export type EffortProject = {
    id: number;
    name: string;
    base_branch: string;
    tracker: Tracker;
    merge_via: MergeVia;
    /** A Folder Project, whose Efforts merge into its folder for the user to commit themselves. */
    folder: boolean;
    /** Whether the Project cuts versioned Releases, so its Efforts carry a Bump. */
    versioned: boolean;
};

/* Releases */

export type Versioning = {
    scheme: string;
    source: string;
    tag: string | null;
    release_branch: string;
    changelog: string | null;
    files: { path: string }[];
};

export type Artifact = { name: string; run: string; files: string[]; timeout: string };

export type Release = {
    id: number;
    project_id: number;
    state: ReleaseState;
    version: string;
    bump: Bump;
    notes: string;
    tag: string | null;
    tagged: boolean;
    url: string | null;
    busy: string | null;
    error: string | null;
    /** Why the checkout's Base branch was left behind after the version commit was pushed. */
    fast_forward_failed: string | null;
    published_at: string | null;
    created_at: string;
};

/** The Release a Project would cut now. */
export type ReleasePreview = {
    current: string;
    version: string;
    bump: Bump;
    released_before: boolean;
    efforts: { id: number; title: string; bump: Bump | null; unbumped: boolean }[];
    blocked: string | null;
};

/** The props of `Efforts/Show`, which its Stage panels share. */
export type EffortPageProps = {
    effort: Effort;
    project: EffortProject;
    claude: ClaudeInfo;
    sessions: PaneSession[];
    /** Newest first. */
    drafts: Draft[];
    tickets: Ticket[];
    gates: Gate[];
    /** Newest first. */
    gate_runs: GateRun[];
    /** Newest first. */
    retros: Retro[];
    /** Whether a Retro on this Effort could file its Issues anywhere. */
    can_retro: boolean;
};

/* Retro */

/** A Retro: a Session of its own that looks back on a Chat or an Effort. */
export type Retro = {
    id: number;
    session_id: number;
    /** When it started. */
    created_at: string;
    /** How many Issues Loom filed from it. */
    filed: number;
    /** Whether its proposed Issues wait on the user. */
    needs_you: boolean;
};

/** The Retro a Retro Session is, with the Chat or Effort it looks back on. */
export type SessionRetro = {
    id: number;
    created_at: string;
    filed: number;
    effort: { id: number; title: string } | null;
    chat: { id: number; title: string } | null;
    needs_you: boolean;
    /** Its proposed Issues Drafts, newest first. */
    drafts: Draft[];
};

/** Whose Tracker a proposed Issue is filed on: this Project's, or Loom's own. */
export type IssueTarget = 'project' | 'loom';

/** An Issue an agent proposes, and its number once Loom filed it. */
export type ProposedIssue = {
    title: string;
    body: string;
    category: IssueCategory;
    target: IssueTarget;
    number?: number;
};

/** What a proposed Issues Draft carries. */
export type ProposedIssuesPayload = { issues: ProposedIssue[] };

/* Triage */

/** What an Issue is. */
export type IssueCategory = 'bug' | 'enhancement';
/** What happens to an Issue next. */
export type IssueState = 'needs-triage' | 'needs-info' | 'ready-for-agent' | 'ready-for-human' | 'wontfix';

/** An open Issue of a Project's Tracker, as the Triage view lists it. */
export type ListedIssue = {
    number: number;
    title: string;
    url: string;
    created_at: string;
    author: string | null;
    category: IssueCategory | null;
    state: IssueState | null;
    /** A needs-info Issue someone commented on since Loom's last Triage comment. */
    replied: boolean;
};

export type IssueNeedingTriage = ListedIssue & {
    /** Its running Triage, if one is. Another User's has no Session to open. */
    triage: { mine: boolean; session_id: number | null; busy: string | null } | null;
};

export type ReadyIssue = ListedIssue & {
    /** Its latest Agent Brief, or else its own text: what an Effort started from it builds. */
    brief: string;
};

export type TriageListing = { needs_triage: IssueNeedingTriage[]; ready: ReadyIssue[] } | { error: string };

/** The outcome a Triage Session submits, as its Draft carries it. */
export type TriageOutcomePayload = { category: IssueCategory; state: IssueState; comment: string };

/** The Triage a Session works on, as its page shows it. */
export type SessionTriage = {
    id: number;
    project_id: number;
    issue_number: number;
    title: string;
    issue_url: string | null;
    state: 'running' | 'done' | 'ended';
    outcome: IssueState | null;
    busy: string | null;
    error: string | null;
    /** Why the checkout's Base branch was left behind after the Triage's documents landed. */
    fast_forward_failed: string | null;
    /** The Project's Base branch, which the Triage's documents land on. */
    base_branch: string;
    pr_url: string | null;
    /** Newest first. */
    drafts: Draft[];
};
