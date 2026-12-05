import { Form, Head, Link, router } from '@inertiajs/react';
import { FolderGit2, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import {
    BrowseFolderButton,
    type SnapshotChoice,
    SnapshotPathsDialog,
    snapshotPaths,
} from '@/components/FolderBrowser';
import { PageBody, PageHeader, Section } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { plural } from '@/lib/labels';

type Project = { id: number; name: string; path: string; efforts_count: number; chats_count: number };

type IndexProps = { projects: Project[] };

const everything: SnapshotChoice = { everything: true, paths: [] };

function RegisterForm() {
    const [path, setPath] = useState('');
    const [snapshot, setSnapshot] = useState<SnapshotChoice>(everything);

    return (
        <Form
            action="/projects"
            method="post"
            resetOnSuccess
            onSuccess={() => {
                setPath('');
                setSnapshot(everything);
            }}
            options={{ preserveScroll: true }}
            transform={(data) => ({
                ...data,
                name: data.name === '' ? null : data.name,
                snapshot_paths: snapshotPaths(snapshot),
            })}
            className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[2fr_1fr_auto] sm:items-start"
        >
            {({ errors, processing }) => (
                <>
                    <div className="grid gap-1.5">
                        <Label htmlFor="project-path">Path</Label>
                        <div className="flex gap-2">
                            <Input
                                id="project-path"
                                name="path"
                                required
                                value={path}
                                onChange={(event) => setPath(event.target.value)}
                                autoComplete="off"
                                spellCheck={false}
                                placeholder="C:\code\my-repo"
                                aria-invalid={errors.path ? true : undefined}
                                aria-describedby={errors.path ? 'project-path-error' : undefined}
                                className="font-mono"
                            />
                            <BrowseFolderButton value={path} onChoose={setPath} />
                        </div>
                        {errors.path && (
                            <p id="project-path-error" className="text-sm text-destructive">
                                {errors.path}
                            </p>
                        )}
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor="project-name">
                            Name <span className="font-normal text-muted-foreground">(optional)</span>
                        </Label>
                        <Input
                            id="project-name"
                            name="name"
                            autoComplete="off"
                            placeholder="The folder's name"
                            aria-invalid={errors.name ? true : undefined}
                        />
                        {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
                    </div>
                    <Button type="submit" disabled={processing} className="sm:mt-5.5">
                        Register
                    </Button>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:col-span-3">
                        <span className="text-sm">
                            Snapshot:{' '}
                            {snapshot.everything ? (
                                'everything'
                            ) : (
                                <span className="font-mono text-xs">{snapshot.paths.join(', ')}</span>
                            )}
                        </span>
                        <SnapshotPathsDialog
                            root={path.trim().replace(/^"|"$/g, '')}
                            initial={snapshot}
                            title="Choose what Loom snapshots"
                            saveLabel="Use these paths"
                            onSave={(choice, close) => {
                                setSnapshot(choice);
                                close();
                            }}
                            trigger={
                                <Button type="button" variant="outline" size="sm" disabled={path.trim() === ''}>
                                    Choose paths…
                                </Button>
                            }
                        />
                        <span className="w-full text-xs text-muted-foreground">
                            Only for a folder that isn't a git repository: Loom saves the choice as snapshot.paths in
                            its .loom/config.yaml.
                        </span>
                        {errors.snapshot_paths && (
                            <p className="w-full text-sm text-destructive">{errors.snapshot_paths}</p>
                        )}
                    </div>
                </>
            )}
        </Form>
    );
}

export default function Index({ projects }: IndexProps) {
    const [removing, setRemoving] = useState<Project | null>(null);
    const removeButton = useRef<HTMLButtonElement | null>(null);

    return (
        <>
            <Head title="Projects" />
            <PageHeader title="Projects" />
            <PageBody>
                <Section
                    title="Register a Project"
                    description="A Project is a folder on this machine that Claude Code works in. A folder inside a git repository registers the whole repository; any other folder becomes a Folder Project, which Loom takes Snapshots of without ever putting a .git in it."
                >
                    <RegisterForm />
                </Section>

                <Section title="Registered Projects">
                    {projects.length === 0 ? (
                        <Empty className="border">
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <FolderGit2 />
                                </EmptyMedia>
                                <EmptyTitle>No Projects yet</EmptyTitle>
                                <EmptyDescription>
                                    Register a repository above to start an Effort or a Chat in it.
                                </EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    ) : (
                        <ul className="divide-y rounded-xl border">
                            {projects.map((project) => (
                                <li key={project.id} className="flex items-center gap-3 px-4 py-3">
                                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <Link
                                            href={`/projects/${project.id}`}
                                            className="w-fit max-w-full truncate rounded-sm text-sm font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                                        >
                                            {project.name}
                                        </Link>
                                        <span
                                            className="truncate font-mono text-xs text-muted-foreground"
                                            title={project.path}
                                        >
                                            {project.path}
                                        </span>
                                    </div>
                                    <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                                        {plural(project.efforts_count, 'Effort')} ·{' '}
                                        {plural(project.chats_count, 'Chat')}
                                    </span>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={`Remove ${project.name}`}
                                        onClick={(event) => {
                                            removeButton.current = event.currentTarget;
                                            setRemoving(project);
                                        }}
                                    >
                                        <Trash2 />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>
            </PageBody>

            <ConfirmDialog
                open={removing !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setRemoving(null);
                    }
                }}
                title={`Remove ${removing?.name ?? 'this Project'}?`}
                description="Loom forgets the Project with its Efforts and Chats. The repository on disk is left as it is."
                confirmLabel="Remove Project"
                destructive
                returnFocusTo={removeButton}
                onConfirm={() => {
                    if (removing !== null) {
                        router.delete(`/projects/${removing.id}`, { preserveScroll: true });
                    }
                }}
            />
        </>
    );
}
