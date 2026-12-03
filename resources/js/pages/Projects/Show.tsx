import { Form, Head, Link } from '@inertiajs/react';
import { CircleAlert, MessageSquarePlus, Plus } from 'lucide-react';
import { useState } from 'react';
import { PageBody, PageHeader, Section } from '@/components/PageHeader';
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
import { Textarea } from '@/components/ui/textarea';
import { sessionStateLabels, stageLabels, timeAgo } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { ClaudeInfo, Gate, SessionState, Stage } from '@/types';

type ShowProps = {
    project: { id: number; name: string; path: string; has_remote: boolean };
    config: {
        present: boolean;
        error: string | null;
        base_branch: string;
        parallel_tickets: number;
        merge_method: string;
        gates: Gate[];
    };
    chats: { id: number; title: string; state: SessionState; updated_at: string }[];
    efforts: { id: number; title: string; stage: Stage; ended: boolean; needs_you: boolean; updated_at: string }[];
    claude: ClaudeInfo;
};

const rowLink =
    'flex items-center gap-3 px-4 py-2.5 text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset';

function StartEffortDialog({ projectId }: { projectId: number }) {
    const [open, setOpen] = useState(false);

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
                                    design.
                                </DialogDescription>
                            </DialogHeader>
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

function Configuration({ config, hasRemote }: Pick<ShowProps, 'config'> & { hasRemote: boolean }) {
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
            <dl className="grid grid-cols-2 gap-4 rounded-xl border p-4 sm:grid-cols-4">
                <Fact label="Base branch">
                    <span className="font-mono text-xs">{config.base_branch}</span>
                </Fact>
                <Fact label="Tickets in parallel">{config.parallel_tickets}</Fact>
                <Fact label="Merge method">{config.merge_method}</Fact>
                <Fact label="Remote">
                    {hasRemote ? 'Connected' : <span className={attentionText}>None: Efforts cannot merge</span>}
                </Fact>
            </dl>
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
                                    <td className="px-4 py-2 text-muted-foreground">
                                        {gate.when === 'ticket' ? 'A Ticket merges' : 'The Effort merges'}
                                    </td>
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

export default function Show({ project, config, chats, efforts }: ShowProps) {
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
                <StartEffortDialog projectId={project.id} />
            </PageHeader>
            <PageBody>
                <p className="-mb-4 font-mono text-xs break-all text-muted-foreground">{project.path}</p>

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
                                        <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs">
                                            {effort.ended ? 'Ended' : stageLabels[effort.stage]}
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
                    <Configuration config={config} hasRemote={project.has_remote} />
                </Section>
            </PageBody>
        </>
    );
}
