import { Form, Head, Link, router } from '@inertiajs/react';
import { CircleAlert, ExternalLink, RotateCw, Send } from 'lucide-react';
import { useState } from 'react';
import { BumpSelect } from '@/components/BumpSelect';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { GateNotRun, GateRunItem } from '@/components/effort/GateRuns';
import { FastForwardFailed } from '@/components/FastForwardFailed';
import { Markdown } from '@/components/Markdown';
import { PageBody, PageHeader, Section } from '@/components/PageHeader';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { bumpLabels, releaseStateLabels } from '@/lib/labels';
import type { Artifact, Bump, Gate, GateRun, Release, Versioning } from '@/types';

type ShowProps = {
    release: Release;
    /** Cut by the signed-in User, who alone approves, revises, retries or ends it. */
    mine: boolean;
    project: { id: number; name: string; base_branch: string };
    versioning: Versioning | null;
    /** The Version the Project is at, while the Release is a Draft. */
    current: string | null;
    efforts: { id: number; title: string; bump: Bump | null; pr_url: string | null; mine: boolean }[];
    /** The Release Gates and Merge Gates the version commit must pass. */
    gates: Gate[];
    artifacts: Artifact[];
    /** Newest first. */
    gate_runs: GateRun[];
    /** The Actions runs of the tag, where a workflow may build more Artifacts. */
    actions_url: string | null;
};

const stateDescriptions: Record<Release['state'], string> = {
    draft: 'Check the Version and the Release notes, then approve. Nothing is pushed or tagged before you do.',
    gating: 'Loom made the version commit and is running the Gates on it.',
    publishing: 'Loom is pushing the version commit, tagging it and publishing the Release.',
    published: 'The Release is tagged and public.',
    failed: 'A step went wrong. Retry once it is fixed.',
    ended: 'This Release was given up. Its Efforts go out with the next one.',
};

function DraftEditor({ release, current }: Pick<ShowProps, 'release' | 'current'>) {
    const bump = release.bump === 'none' ? null : release.bump;

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end gap-3">
                <div className="grid gap-1.5">
                    <Label>Bump{current !== null ? ` from ${current}` : ''}</Label>
                    <BumpSelect
                        value={bump}
                        placeholder="Set by hand"
                        onChange={(changed) =>
                            router.put(`/releases/${release.id}`, { bump: changed }, { preserveScroll: true })
                        }
                        className="w-44"
                    />
                </div>
                <Form
                    action={`/releases/${release.id}`}
                    method="put"
                    options={{ preserveScroll: true }}
                    className="flex items-end gap-2"
                >
                    {({ errors, processing }) => (
                        <div className="grid gap-1.5">
                            <Label htmlFor="release-version">Version</Label>
                            <div className="flex gap-2">
                                <Input
                                    id="release-version"
                                    name="version"
                                    key={release.version}
                                    defaultValue={release.version}
                                    autoComplete="off"
                                    className="w-32 font-mono"
                                    aria-invalid={errors.version ? true : undefined}
                                />
                                <Button type="submit" variant="outline" size="sm" disabled={processing}>
                                    Set
                                </Button>
                            </div>
                            {errors.version && <p className="text-sm text-destructive">{errors.version}</p>}
                        </div>
                    )}
                </Form>
            </div>
            <Form
                action={`/releases/${release.id}`}
                method="put"
                options={{ preserveScroll: true }}
                className="grid gap-1.5"
            >
                {({ processing }) => (
                    <>
                        <Label htmlFor="release-notes">Release notes</Label>
                        <Textarea
                            id="release-notes"
                            name="notes"
                            key={release.notes}
                            defaultValue={release.notes}
                            className="min-h-48 font-mono text-xs"
                        />
                        <div>
                            <Button type="submit" variant="outline" size="sm" disabled={processing}>
                                Save the notes
                            </Button>
                        </div>
                    </>
                )}
            </Form>
        </div>
    );
}

export default function Show({
    release,
    mine,
    project,
    versioning,
    current,
    efforts,
    gates,
    artifacts,
    gate_runs,
    actions_url,
}: ShowProps) {
    const [ending, setEnding] = useState(false);
    const busy = release.busy !== null;
    const endable = mine && !release.tagged && (release.state === 'draft' || release.state === 'failed');
    const title = `Release ${release.tag ?? release.version}`;

    return (
        <>
            <Head title={title} />
            <PageHeader
                title={title}
                crumbs={[{ label: project.name, href: `/projects/${project.id}` }]}
                meta={
                    <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs">
                        {releaseStateLabels[release.state]}
                    </span>
                }
            >
                {endable && (
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEnding(true)}>
                        End Release…
                    </Button>
                )}
                {mine && release.state === 'failed' && (
                    <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => router.post(`/releases/${release.id}/retry`, {}, { preserveScroll: true })}
                    >
                        <RotateCw data-icon="inline-start" />
                        Retry
                    </Button>
                )}
                {mine && release.state === 'draft' && (
                    <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => router.post(`/releases/${release.id}/approval`, {}, { preserveScroll: true })}
                    >
                        <Send data-icon="inline-start" />
                        Approve and publish
                    </Button>
                )}
            </PageHeader>

            {busy && (
                <div
                    role="status"
                    className="flex min-h-8 shrink-0 items-center gap-2 border-b bg-muted/40 px-4 py-1.5 text-xs"
                >
                    <Spinner aria-hidden="true" role="presentation" aria-label={undefined} className="size-3.5" />
                    {release.busy}
                </div>
            )}

            <PageBody>
                <p className="-mb-4 text-sm text-muted-foreground">
                    {stateDescriptions[release.state]}
                    {!mine && ' Only the User who cut this Release can approve, retry or end it.'}
                </p>

                {release.fast_forward_failed !== null && (
                    <FastForwardFailed
                        landed="Published."
                        baseBranch={project.base_branch}
                        reason={release.fast_forward_failed}
                        projectId={project.id}
                    />
                )}

                {release.error !== null && (
                    <Alert variant="destructive">
                        <CircleAlert />
                        <AlertTitle>The last step failed</AlertTitle>
                        <AlertDescription className="font-mono text-xs whitespace-pre-wrap">
                            {release.error}
                        </AlertDescription>
                    </Alert>
                )}

                {actions_url !== null && (
                    <a
                        href={actions_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="flex w-fit items-center gap-1 text-sm underline underline-offset-3"
                    >
                        Workflows run on the tag
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                    </a>
                )}

                {release.url !== null && (
                    <a
                        href={release.url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="flex w-fit items-center gap-1 text-sm underline underline-offset-3"
                    >
                        The Release on GitHub
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                    </a>
                )}

                <Section
                    title={`Version ${release.version}`}
                    description={
                        release.bump === 'none'
                            ? 'The Version as the files say.'
                            : `A ${bumpLabels[release.bump].toLowerCase()} Bump.`
                    }
                >
                    {mine && release.state === 'draft' ? (
                        <DraftEditor release={release} current={current} />
                    ) : (
                        <div className="rounded-xl border p-4">
                            <Markdown>{release.notes || '_No Release notes._'}</Markdown>
                        </div>
                    )}
                </Section>

                <Section title="Efforts" description="What merged into the Base branch since the last Release.">
                    {efforts.length === 0 ? (
                        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                            No Efforts: this Release carries only what reached {project.base_branch} outside Loom.
                        </p>
                    ) : (
                        <ul className="divide-y overflow-hidden rounded-xl border">
                            {efforts.map((effort) => (
                                <li key={effort.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                                    {effort.mine ? (
                                        <Link
                                            href={`/efforts/${effort.id}`}
                                            className="min-w-0 flex-1 truncate hover:underline"
                                        >
                                            {effort.title}
                                        </Link>
                                    ) : (
                                        <span className="min-w-0 flex-1 truncate">{effort.title}</span>
                                    )}
                                    <span className="shrink-0 text-xs text-muted-foreground">
                                        {effort.bump === null ? 'Patch (no Bump set)' : bumpLabels[effort.bump]}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>

                <Section title="Gates" description="Checked on the version commit before it is pushed and tagged.">
                    {gates.length === 0 ? (
                        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                            No Release Gates or Merge Gates declared.
                        </p>
                    ) : (
                        <div className="divide-y overflow-hidden rounded-xl border">
                            {gates.map((gate) => {
                                const run = gate_runs.find((candidate) => candidate.name === gate.name);
                                return run ? (
                                    <GateRunItem key={gate.name} run={run} />
                                ) : (
                                    <GateNotRun key={gate.name} gate={gate} />
                                );
                            })}
                        </div>
                    )}
                </Section>

                {artifacts.length > 0 && (
                    <Section title="Artifacts" description="Built by Loom and attached to the Release.">
                        <ul className="divide-y overflow-hidden rounded-xl border">
                            {artifacts.map((artifact) => (
                                <li key={artifact.name} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm">
                                    <span className="font-medium">{artifact.name}</span>
                                    <span className="font-mono text-xs text-muted-foreground">
                                        {artifact.files.join(', ')}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </Section>
                )}

                {versioning !== null && (
                    <p className="text-xs text-muted-foreground">
                        Tagged {versioning.tag === null ? 'never' : <code className="font-mono">{versioning.tag}</code>}{' '}
                        on <code className="font-mono">{versioning.release_branch}</code>
                        {versioning.changelog !== null && (
                            <>
                                , with the notes added to <code className="font-mono">{versioning.changelog}</code>
                            </>
                        )}
                        .
                    </p>
                )}
            </PageBody>

            <ConfirmDialog
                open={ending}
                onOpenChange={setEnding}
                title="End this Release?"
                description="Nothing has been tagged yet. Its Efforts go out with the next Release."
                confirmLabel="End Release"
                destructive
                onConfirm={() => router.delete(`/releases/${release.id}`, { preserveScroll: true })}
            />
        </>
    );
}
