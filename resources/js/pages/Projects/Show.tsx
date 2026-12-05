import { Form, Head, Link, router } from '@inertiajs/react';
import { CircleAlert, Map as MapIcon, MessageSquarePlus, Plus, Tag } from 'lucide-react';
import { useId, useState } from 'react';
import { PageBody, PageHeader, Section } from '@/components/PageHeader';
import { BumpSelect } from '@/components/BumpSelect';
import { SnapshotPathsDialog, snapshotPaths } from '@/components/FolderBrowser';
import { attentionText, SessionStateIcon } from '@/components/SessionStateBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import {
    bumpLabels,
    mapStateLabels,
    releaseStateLabels,
    routeLabels,
    effortStanding,
    sessionStateLabels,
    timeAgo,
} from '@/lib/labels';
import { cn } from '@/lib/utils';
import type {
    Bump,
    ClaudeInfo,
    Gate,
    MapState,
    MergeVia,
    Release,
    ReleasePreview,
    Route,
    SessionState,
    Stage,
    Tracker,
    Versioning,
    VersionControl,
} from '@/types';

/** How a Chat's Commits are written: a style for the drafter, and the model that drafts. */
type CommitSetup = { style: string | null; model: string | null };

type ShowProps = {
    project: {
        id: number;
        name: string;
        path: string;
        /** Whether the Project is a folder that isn't a git repository, which Loom takes Snapshots of. */
        folder: boolean;
        /** How a Folder Project's first Snapshot is going; null for a git Project. */
        snapshot: { state: 'taking' | 'done' | 'failed'; error: string | null } | null;
        /** Why Efforts can't start in the Project yet, if they can't. */
        efforts_refused: string | null;
        /** The version control the Project's folder is under, which a Chat's Commit goes to. */
        version_control: VersionControl | null;
        /** This machine's own commit setup for the Project, which wins over the file's. */
        commit: CommitSetup & { default_model: string };
    };
    config: {
        present: boolean;
        error: string | null;
        base_branch: string;
        parallel_tickets: number;
        merge_method: string;
        tracker: Tracker;
        merge_via: MergeVia;
        docs_folder: string;
        /** The Project's repository page on GitHub, when its origin is there. */
        github_url: string | null;
        /** What a Folder Project's Snapshots hold; empty means everything. */
        snapshot_paths: string[];
        /** Gitignore-style patterns a Folder Project's Snapshots leave out. */
        ignore: string[];
        gates: Gate[];
        versioning: Versioning | null;
        /** The commit setup `.loom/config.yaml` declares. */
        commit: CommitSetup;
    };
    chats: { id: number; title: string; state: SessionState; updated_at: string }[];
    efforts: {
        id: number;
        title: string;
        route: Route;
        stage: Stage;
        blocked: boolean;
        ended: boolean;
        needs_you: boolean;
        updated_at: string;
    }[];
    maps: { id: number; title: string; state: MapState; ended: boolean; updated_at: string }[];
    claude: ClaudeInfo;
    releases: {
        /** The Release the Project would cut now; null while one is under way or it doesn't version. */
        next: ReleasePreview | null;
        next_error: string | null;
        /** Why the Project can't cut Releases at all, when it doesn't merge through GitHub pull requests. */
        unavailable: string | null;
        /** Newest first. */
        history: Release[];
    };
};

const gateTriggers: Record<Gate['when'], string> = {
    ticket: 'A Ticket merges',
    merge: 'The Effort merges',
    release: 'A Release is tagged',
};

const rowLink =
    'flex items-center gap-3 px-4 py-2.5 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset';

/** The Routes an Effort can start on, Quick first as the usual one. */
const startRoutes: { value: Route; hint: string }[] = [
    { value: 'quick', hint: 'Grill, then build it in the same Session: no Spec, no Tickets.' },
    { value: 'full', hint: 'Grill, Spec and Tickets, then the Tickets are built several at a time.' },
    { value: 'bug', hint: 'Diagnose something broken and fix it with a regression test.' },
];

/** The parts of a bug report, joined into a Bug Effort's idea under these headings. */
const bugReportParts = [
    { key: 'broken', heading: "What's broken", placeholder: 'Exporting a Release to CSV fails.' },
    { key: 'steps', heading: 'Steps to reproduce', placeholder: '1. Open a Release.\n2. Click Export.' },
    { key: 'expected', heading: 'Expected', placeholder: 'A CSV file downloads.' },
    { key: 'actual', heading: 'Actual', placeholder: 'An error toast, and nothing downloads.' },
] as const;

type BugReport = Record<(typeof bugReportParts)[number]['key'], string>;

function bugReportIdea(report: BugReport): string {
    return bugReportParts.map((part) => `## ${part.heading}\n\n${report[part.key].trim()}`).join('\n\n');
}

/** The bug report's four fields, sent as the Effort's idea. */
function BugReportFields({ error }: { error?: string }) {
    const [report, setReport] = useState<BugReport>({ broken: '', steps: '', expected: '', actual: '' });

    return (
        <fieldset className="grid gap-3">
            <legend className="mb-1.5 text-sm font-medium">Bug report</legend>
            <input type="hidden" name="idea" value={bugReportIdea(report)} />
            {bugReportParts.map((part) => (
                <div key={part.key} className="grid gap-1.5">
                    <Label htmlFor={`effort-bug-${part.key}`}>{part.heading}</Label>
                    <Textarea
                        id={`effort-bug-${part.key}`}
                        required
                        value={report[part.key]}
                        onChange={(event) => setReport({ ...report, [part.key]: event.target.value })}
                        placeholder={part.placeholder}
                        className="max-h-48 min-h-16"
                    />
                </div>
            ))}
            {error && <p className="text-sm text-destructive">{error}</p>}
        </fieldset>
    );
}

function StartEffortDialog({ projectId, refused }: { projectId: number; refused: string | null }) {
    const [open, setOpen] = useState(false);
    const [route, setRoute] = useState<Route>('quick');

    if (refused !== null) {
        return (
            <Button size="sm" disabled title={refused}>
                <Plus data-icon="inline-start" />
                Start an Effort
            </Button>
        );
    }

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button size="sm">
                    <Plus data-icon="inline-start" />
                    Start an Effort
                </Button>
            </DialogTrigger>
            <DialogContent>
                <Form
                    action={`/projects/${projectId}/efforts`}
                    method="post"
                    onSuccess={() => setOpen(false)}
                    className="grid gap-4"
                >
                    {({ errors, processing }) => (
                        <>
                            <DialogHeader>
                                <DialogTitle>Start an Effort</DialogTitle>
                                <DialogDescription>
                                    An Effort takes one piece of work from an idea to a change merged into the Base
                                    branch. It begins with the Grill Stage, where you and Claude Code agree on the
                                    design, or for a bug with the Diagnose Stage, where Claude Code finds its cause and
                                    fixes it.
                                </DialogDescription>
                            </DialogHeader>
                            <fieldset className="grid gap-1.5">
                                <legend className="mb-1.5 text-sm font-medium">Route</legend>
                                <RadioGroup
                                    name="route"
                                    value={route}
                                    onValueChange={(value) => setRoute(value as Route)}
                                    className="gap-2"
                                >
                                    {startRoutes.map((route) => (
                                        <div key={route.value} className="flex items-start gap-2">
                                            <RadioGroupItem
                                                id={`effort-route-${route.value}`}
                                                value={route.value}
                                                aria-describedby={`effort-route-${route.value}-hint`}
                                                className="mt-0.5"
                                            />
                                            <div className="grid gap-0.5">
                                                <Label htmlFor={`effort-route-${route.value}`}>
                                                    {routeLabels[route.value]}
                                                </Label>
                                                <p
                                                    id={`effort-route-${route.value}-hint`}
                                                    className="text-xs text-muted-foreground"
                                                >
                                                    {route.hint}
                                                </p>
                                            </div>
                                        </div>
                                    ))}
                                </RadioGroup>
                                {errors.route && <p className="text-sm text-destructive">{errors.route}</p>}
                            </fieldset>
                            <div className="grid gap-1.5">
                                <Label htmlFor="effort-title">Title</Label>
                                <Input
                                    id="effort-title"
                                    name="title"
                                    required
                                    autoFocus
                                    autoComplete="off"
                                    placeholder="Rename Projects from their page"
                                    aria-invalid={errors.title ? true : undefined}
                                />
                                {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}
                            </div>
                            {route === 'bug' ? (
                                <BugReportFields error={errors.idea} />
                            ) : (
                                <div className="grid gap-1.5">
                                    <Label htmlFor="effort-idea">Idea</Label>
                                    <Textarea
                                        id="effort-idea"
                                        name="idea"
                                        required
                                        placeholder="What should change, and why. A few sentences are enough: the Grill Stage fills in the rest."
                                        aria-invalid={errors.idea ? true : undefined}
                                        className="max-h-80 min-h-32"
                                    />
                                    {errors.idea && <p className="text-sm text-destructive">{errors.idea}</p>}
                                </div>
                            )}
                            <DialogFooter>
                                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={processing}>
                                    Start Effort
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </Form>
            </DialogContent>
        </Dialog>
    );
}

function StartMapDialog({ projectId, refused }: { projectId: number; refused: string | null }) {
    const [open, setOpen] = useState(false);

    if (refused !== null) {
        return (
            <Button variant="outline" size="sm" disabled title={refused}>
                <MapIcon data-icon="inline-start" />
                Start Map
            </Button>
        );
    }

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                    <MapIcon data-icon="inline-start" />
                    Start Map
                </Button>
            </DialogTrigger>
            <DialogContent>
                <Form
                    action={`/projects/${projectId}/maps`}
                    method="post"
                    onSuccess={() => setOpen(false)}
                    className="grid gap-4"
                >
                    {({ errors, processing }) => (
                        <>
                            <DialogHeader>
                                <DialogTitle>Start a Map</DialogTitle>
                                <DialogDescription>
                                    A Map is for work too big and foggy for one Effort. It begins with Charting, where
                                    you and Claude Code name its Destination and the Decisions on the way there.
                                </DialogDescription>
                            </DialogHeader>
                            <div className="grid gap-1.5">
                                <Label htmlFor="map-title">Title</Label>
                                <Input
                                    id="map-title"
                                    name="title"
                                    required
                                    autoFocus
                                    autoComplete="off"
                                    placeholder="Plugins for Loom"
                                    aria-invalid={errors.title ? true : undefined}
                                />
                                {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}
                            </div>
                            <div className="grid gap-1.5">
                                <Label htmlFor="map-idea">Idea</Label>
                                <Textarea
                                    id="map-idea"
                                    name="idea"
                                    required
                                    placeholder="Where you want to end up, and what you don't know yet. Loose is fine: Charting fills in the rest."
                                    aria-invalid={errors.idea ? true : undefined}
                                    className="max-h-80 min-h-32"
                                />
                                {errors.idea && <p className="text-sm text-destructive">{errors.idea}</p>}
                            </div>
                            <DialogFooter>
                                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={processing}>
                                    Start Map
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </Form>
            </DialogContent>
        </Dialog>
    );
}

function CutReleaseDialog({ projectId, next }: { projectId: number; next: ReleasePreview }) {
    const [open, setOpen] = useState(false);
    const [bump, setBump] = useState<Bump | null>(null);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button size="sm" variant="outline">
                    <Tag data-icon="inline-start" />
                    Cut a Release
                </Button>
            </DialogTrigger>
            <DialogContent>
                <Form
                    action={`/projects/${projectId}/releases`}
                    method="post"
                    transform={(data) => ({ ...data, bump: bump ?? undefined })}
                    onSuccess={() => setOpen(false)}
                    className="grid gap-4"
                >
                    {({ errors, processing }) => (
                        <>
                            <DialogHeader>
                                <DialogTitle>Cut a Release</DialogTitle>
                                <DialogDescription>
                                    {next.released_before
                                        ? `The Efforts merged since ${next.current} make it ${next.version}.`
                                        : `Nothing has been released yet, so the first Release is ${next.version} as the files say.`}{' '}
                                    Loom prepares a Draft with its Release notes for you to check before anything is
                                    pushed or tagged.
                                </DialogDescription>
                            </DialogHeader>
                            <div className="grid gap-1.5">
                                <Label>Bump</Label>
                                <BumpSelect
                                    value={bump}
                                    onChange={setBump}
                                    placeholder={`As the Efforts say: ${bumpLabels[next.bump]}`}
                                    className="w-full"
                                />
                            </div>
                            <div className="grid gap-1.5">
                                <Label htmlFor="release-version">Or an exact Version</Label>
                                <Input
                                    id="release-version"
                                    name="version"
                                    autoComplete="off"
                                    placeholder={next.version}
                                    aria-invalid={errors.version ? true : undefined}
                                />
                                {errors.version && <p className="text-sm text-destructive">{errors.version}</p>}
                            </div>
                            <DialogFooter>
                                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={processing}>
                                    Prepare the Draft
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </Form>
            </DialogContent>
        </Dialog>
    );
}

function Releases({ project, releases }: Pick<ShowProps, 'project' | 'releases'>) {
    const { next, history } = releases;

    return (
        <div className="flex flex-col gap-3">
            {releases.next_error !== null && (
                <Alert variant="destructive">
                    <CircleAlert />
                    <AlertTitle>Loom can't work out the next Version</AlertTitle>
                    <AlertDescription className="whitespace-pre-wrap">{releases.next_error}</AlertDescription>
                </Alert>
            )}
            {next !== null && (
                <div className="flex flex-col gap-3 rounded-xl border p-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <p className="text-sm">
                            Next: <span className="font-mono font-medium">{next.version}</span>
                            <span className="text-muted-foreground">
                                {next.released_before
                                    ? ` · ${bumpLabels[next.bump]} from ${next.current}`
                                    : ' · the first Release'}
                            </span>
                        </p>
                        <div className="ml-auto">
                            <CutReleaseDialog projectId={project.id} next={next} />
                        </div>
                    </div>
                    {next.blocked !== null && <p className="text-sm text-muted-foreground">{next.blocked}</p>}
                    {next.efforts.length > 0 && (
                        <ul className="flex flex-col gap-1 text-sm">
                            {next.efforts.map((effort) => (
                                <li key={effort.id} className="flex items-center gap-2">
                                    <Link href={`/efforts/${effort.id}`} className="min-w-0 truncate hover:underline">
                                        {effort.title}
                                    </Link>
                                    <span className="shrink-0 text-xs text-muted-foreground">
                                        {effort.bump === null ? 'Patch' : bumpLabels[effort.bump]}
                                    </span>
                                    {effort.unbumped && (
                                        <span className={cn('shrink-0 text-xs', attentionText)}>
                                            merged without a Bump
                                        </span>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
            {history.length === 0 ? (
                <EmptyRow>No Releases yet.</EmptyRow>
            ) : (
                <ul className="divide-y overflow-hidden rounded-xl border">
                    {history.map((release) => (
                        <li key={release.id}>
                            <Link href={`/releases/${release.id}`} className={rowLink}>
                                <span className="min-w-0 flex-1 truncate font-mono font-medium">
                                    {release.tag ?? release.version}
                                </span>
                                <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs">
                                    {releaseStateLabels[release.state]}
                                </span>
                                <span className="hidden w-28 shrink-0 text-right text-xs text-muted-foreground sm:inline">
                                    {timeAgo(release.published_at ?? release.created_at)}
                                </span>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function EmptyRow({ children }: { children: React.ReactNode }) {
    return (
        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            {children}
        </p>
    );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm">{children}</dd>
        </div>
    );
}

function FirstSnapshot({ snapshot }: { snapshot: NonNullable<ShowProps['project']['snapshot']> }) {
    if (snapshot.state === 'taking') {
        return (
            <Alert>
                <Spinner />
                <AlertTitle>Taking the first Snapshot</AlertTitle>
                <AlertDescription>
                    Loom is copying this folder into its own repository. Efforts can start once it is done; a large
                    folder takes a while.
                </AlertDescription>
            </Alert>
        );
    }

    if (snapshot.state === 'failed') {
        return (
            <Alert variant="destructive">
                <CircleAlert />
                <AlertTitle>The first Snapshot failed, so Efforts can't start</AlertTitle>
                <AlertDescription className="font-mono text-xs whitespace-pre-wrap">{snapshot.error}</AlertDescription>
            </Alert>
        );
    }

    return null;
}

function ChangeSnapshotPaths({ project, paths }: { project: ShowProps['project']; paths: string[] }) {
    return (
        <SnapshotPathsDialog
            root={project.path}
            initial={{ everything: paths.length === 0, paths }}
            title="Change what Loom snapshots"
            saveLabel="Save and take a Snapshot"
            onSave={(choice, close) =>
                router.put(
                    `/projects/${project.id}/snapshot-paths`,
                    { paths: snapshotPaths(choice) },
                    { preserveScroll: true, onSuccess: close },
                )
            }
            trigger={
                <Button type="button" variant="outline" size="xs" className="w-fit">
                    Change…
                </Button>
            }
        />
    );
}

function CommitStyle({ project, declared }: { project: ShowProps['project']; declared: CommitSetup }) {
    const own = project.commit;
    const style = own.style ?? declared.style;
    const model = own.model ?? declared.model ?? own.default_model;
    const from = (mine: string | null, file: string | null) =>
        mine !== null ? 'set on this machine' : file !== null ? 'from .loom/config.yaml' : 'the default';

    return (
        <div className="grid gap-3 rounded-xl border p-4">
            <div className="flex items-start justify-between gap-3">
                <div className="grid gap-0.5">
                    <h3 className="text-sm font-medium">Commits from Chats</h3>
                    <p className="text-xs text-muted-foreground">
                        {project.version_control === null
                            ? 'This folder is under neither git nor SVN, so its Chats have nothing to commit to.'
                            : `A Chat commits to ${project.version_control === 'git' ? 'git and pushes' : 'SVN'}. ${model} drafts the message (${from(own.model, declared.model)}).`}
                    </p>
                </div>
                <CommitStyleDialog project={project} declared={declared} />
            </div>
            {style === null ? (
                <p className="text-sm text-muted-foreground">No style set: messages follow the recent history.</p>
            ) : (
                <div className="grid gap-1">
                    <p className="text-xs text-muted-foreground">Style, {from(own.style, declared.style)}</p>
                    <p className="rounded-lg bg-muted/50 px-3 py-2 font-mono text-xs whitespace-pre-wrap">{style}</p>
                </div>
            )}
        </div>
    );
}

function CommitStyleDialog({ project, declared }: { project: ShowProps['project']; declared: CommitSetup }) {
    const [open, setOpen] = useState(false);
    const mineSet = project.commit.style !== null || project.commit.model !== null;
    const [place, setPlace] = useState<'machine' | 'file'>(mineSet ? 'machine' : 'file');
    const shown = place === 'machine' && mineSet ? project.commit : declared;
    const [style, setStyle] = useState(shown.style ?? '');
    const [model, setModel] = useState(shown.model ?? '');
    const [saving, setSaving] = useState(false);
    const id = useId();

    const choose = (chosen: 'machine' | 'file') => {
        const from = chosen === 'machine' ? project.commit : declared;
        setPlace(chosen);
        setStyle(from.style ?? '');
        setModel(from.model ?? '');
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button type="button" variant="outline" size="xs">
                    Change…
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-xl">
                <form
                    className="grid gap-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        router.put(
                            `/projects/${project.id}/commit-setup`,
                            { style, model, place },
                            {
                                preserveScroll: true,
                                onStart: () => setSaving(true),
                                onFinish: () => setSaving(false),
                                onSuccess: () => setOpen(false),
                            },
                        );
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>How Commits are written</DialogTitle>
                        <DialogDescription>
                            Describe your commit convention in your own words, with an example if it helps. A
                            Chat&apos;s Commit hands it to the model that drafts the message, along with the branch name
                            and the recent commits.
                        </DialogDescription>
                    </DialogHeader>
                    <RadioGroup
                        aria-label="Where the setting is kept"
                        value={place}
                        onValueChange={(chosen) => choose(chosen as 'machine' | 'file')}
                        className="gap-1.5"
                    >
                        <div className="flex items-center gap-2">
                            <RadioGroupItem id={`${id}-machine`} value="machine" />
                            <Label htmlFor={`${id}-machine`} className="font-normal">
                                On this machine only, over what the Project&apos;s file says
                            </Label>
                        </div>
                        <div className="flex items-center gap-2">
                            <RadioGroupItem id={`${id}-file`} value="file" />
                            <Label htmlFor={`${id}-file`} className="font-normal">
                                In <code className="font-mono text-xs">.loom/config.yaml</code>, shared with everyone
                            </Label>
                        </div>
                    </RadioGroup>
                    <div className="grid gap-1.5">
                        <Label htmlFor={`${id}-style`}>Style</Label>
                        <Textarea
                            id={`${id}-style`}
                            value={style}
                            onChange={(event) => setStyle(event.target.value)}
                            className="max-h-80 min-h-32 font-mono text-xs"
                            placeholder={
                                'e.g. Start with the ticket ID from the branch name, like ABC-123: Fix the parser.\nImperative subject under 72 characters; the body says why.'
                            }
                        />
                        <p className="text-xs text-muted-foreground">Leave it empty to follow the recent history.</p>
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor={`${id}-model`}>Model that drafts</Label>
                        <Input
                            id={`${id}-model`}
                            value={model}
                            onChange={(event) => setModel(event.target.value)}
                            autoComplete="off"
                            placeholder={project.commit.default_model}
                            className="font-mono text-xs"
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={saving}>
                            Save
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}

function Configuration({ config, project }: Pick<ShowProps, 'config' | 'project'>) {
    const folder = project.folder;

    return (
        <div className="flex flex-col gap-3">
            {config.error !== null && (
                <Alert variant="destructive">
                    <CircleAlert />
                    <AlertTitle>The .loom configuration could not be read</AlertTitle>
                    <AlertDescription className="font-mono text-xs whitespace-pre-wrap">
                        {config.error}
                    </AlertDescription>
                </Alert>
            )}
            {!config.present && (
                <Alert>
                    <CircleAlert />
                    <AlertTitle>This Project has no .loom folder</AlertTitle>
                    <AlertDescription>
                        Loom works with the defaults below. Add a <code className="font-mono text-xs">.loom</code>{' '}
                        folder at the root of the repository to set its Base branch and merge method and to declare the
                        Gates a change must pass.
                    </AlertDescription>
                </Alert>
            )}
            <dl className="grid grid-cols-2 gap-4 rounded-xl border p-4 sm:grid-cols-3">
                <Fact label="Base branch">
                    <span className="font-mono text-xs">{config.base_branch}</span>
                </Fact>
                <Fact label="Tickets in parallel">{config.parallel_tickets}</Fact>
                <Fact label="Merge method">{config.merge_method}</Fact>
                <Fact label="Tracker">
                    {config.tracker === 'github' ? (
                        'GitHub issues'
                    ) : (
                        <>
                            Local Tracker, in <span className="font-mono text-xs">{config.docs_folder}</span>
                        </>
                    )}
                </Fact>
                {folder && (
                    <Fact label="Snapshot">
                        <span className="flex flex-col items-start gap-1">
                            {config.snapshot_paths.length === 0 ? (
                                'Everything'
                            ) : (
                                <span className="font-mono text-xs">{config.snapshot_paths.join(', ')}</span>
                            )}
                            <ChangeSnapshotPaths project={project} paths={config.snapshot_paths} />
                        </span>
                    </Fact>
                )}
                <Fact label="Merges via">
                    {config.merge_via === 'pull_request' ? 'GitHub pull requests' : 'Local merge into your checkout'}
                </Fact>
            </dl>
            <CommitStyle project={project} declared={config.commit} />
            {config.gates.length === 0 ? (
                <EmptyRow>No Gates declared. A change moves on without checks.</EmptyRow>
            ) : (
                <div className="relative overflow-x-auto rounded-xl border">
                    <table className="w-full min-w-max text-left text-sm">
                        <caption className="sr-only">Gates</caption>
                        <thead className="text-xs text-muted-foreground">
                            <tr className="border-b">
                                <th scope="col" className="px-4 py-2 font-medium">
                                    Gate
                                </th>
                                <th scope="col" className="px-4 py-2 font-medium">
                                    Runs before
                                </th>
                                <th scope="col" className="px-4 py-2 font-medium">
                                    Command
                                </th>
                                <th scope="col" className="px-4 py-2 font-medium">
                                    Timeout
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {config.gates.map((gate) => (
                                <tr key={`${gate.when}:${gate.name}`}>
                                    <th scope="row" className="px-4 py-2 font-medium">
                                        {gate.name}
                                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                                            {gate.kind}
                                        </span>
                                    </th>
                                    <td className="px-4 py-2 text-muted-foreground">{gateTriggers[gate.when]}</td>
                                    <td className="px-4 py-2 font-mono text-xs">{gate.run}</td>
                                    <td className="px-4 py-2 text-muted-foreground">{gate.timeout}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

export default function Show({ project, config, chats, efforts, maps, releases }: ShowProps) {
    return (
        <>
            <Head title={project.name} />
            <PageHeader title={project.name} crumbs={[{ label: 'Projects', href: '/projects' }]}>
                <Button asChild variant="outline" size="sm">
                    <Link href={`/?project=${project.id}`}>
                        <MessageSquarePlus data-icon="inline-start" />
                        New chat
                    </Link>
                </Button>
                <StartMapDialog projectId={project.id} refused={project.efforts_refused} />
                <StartEffortDialog projectId={project.id} refused={project.efforts_refused} />
            </PageHeader>
            <PageBody>
                <p className="-mb-4 font-mono text-xs break-all text-muted-foreground">{project.path}</p>

                {project.snapshot !== null && <FirstSnapshot snapshot={project.snapshot} />}

                <Section
                    title="Efforts"
                    description="Pieces of work travelling through Stages towards the Base branch."
                >
                    {efforts.length === 0 ? (
                        <EmptyRow>No Efforts yet. Start one from an idea with the button above.</EmptyRow>
                    ) : (
                        <ul className="divide-y overflow-hidden rounded-xl border">
                            {efforts.map((effort) => (
                                <li key={effort.id}>
                                    <Link href={`/efforts/${effort.id}`} className={rowLink}>
                                        <span className="min-w-0 flex-1 truncate font-medium">{effort.title}</span>
                                        {effort.needs_you && (
                                            <span className={cn('shrink-0 text-xs font-medium', attentionText)}>
                                                Needs you
                                            </span>
                                        )}
                                        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                                            {routeLabels[effort.route]}
                                        </span>
                                        <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs">
                                            {effortStanding(effort)}
                                        </span>
                                        <span className="hidden w-28 shrink-0 text-right text-xs text-muted-foreground sm:inline">
                                            {timeAgo(effort.updated_at)}
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>

                <Section
                    title="Maps"
                    description="Work too big for one Effort, charted as Decisions and handed off as Efforts."
                >
                    {maps.length === 0 ? (
                        <EmptyRow>No Maps yet. Start one when the work is too foggy for one Effort.</EmptyRow>
                    ) : (
                        <ul className="divide-y overflow-hidden rounded-xl border">
                            {maps.map((map) => (
                                <li key={map.id}>
                                    <Link href={`/maps/${map.id}`} className={rowLink}>
                                        <span className="min-w-0 flex-1 truncate font-medium">{map.title}</span>
                                        <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs">
                                            {map.ended ? 'Ended' : mapStateLabels[map.state]}
                                        </span>
                                        <span className="hidden w-28 shrink-0 text-right text-xs text-muted-foreground sm:inline">
                                            {timeAgo(map.updated_at)}
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>

                <Section
                    title="Releases"
                    description={
                        config.versioning === null
                            ? 'Numbered versions of the Project, with what merged since the last.'
                            : `Numbered versions cut from ${config.versioning.release_branch}, with what merged since the last.`
                    }
                >
                    {releases.unavailable !== null ? (
                        <EmptyRow>{releases.unavailable}</EmptyRow>
                    ) : config.versioning === null ? (
                        <EmptyRow>
                            This Project doesn't version its Releases, so its Efforts carry no Bump. Add a{' '}
                            <code className="font-mono text-xs">versioning</code> block to{' '}
                            <code className="font-mono text-xs">.loom/config.yaml</code> to cut Releases.
                        </EmptyRow>
                    ) : (
                        <Releases project={project} releases={releases} />
                    )}
                </Section>

                <Section title="Chats" description="Free-form conversations with Claude Code in this Project.">
                    {chats.length === 0 ? (
                        <EmptyRow>
                            No Chats in this Project yet.{' '}
                            <Link
                                href={`/?project=${project.id}`}
                                className="underline underline-offset-3 hover:text-foreground"
                            >
                                Start one
                            </Link>
                        </EmptyRow>
                    ) : (
                        <ul className="divide-y overflow-hidden rounded-xl border">
                            {chats.map((chat) => (
                                <li key={chat.id}>
                                    <Link href={`/sessions/${chat.id}`} className={rowLink}>
                                        <SessionStateIcon state={chat.state} />
                                        <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                                        <span className="shrink-0 text-xs text-muted-foreground">
                                            {sessionStateLabels[chat.state]}
                                        </span>
                                        <span className="hidden w-28 shrink-0 text-right text-xs text-muted-foreground sm:inline">
                                            {timeAgo(chat.updated_at)}
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>

                <Section title="Configuration" description="What this Project declares in its .loom folder.">
                    <Configuration config={config} project={project} />
                </Section>
            </PageBody>
        </>
    );
}
