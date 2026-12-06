import { Form, Head, router, usePage } from '@inertiajs/react';
import { Trash2, UserRound } from 'lucide-react';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { logIn, loginSummary } from '@/components/Login';
import { PageBody, PageHeader, Section } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { plural } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { usageSummary } from '@/lib/usage';
import type { Login, SharedProps, Usage } from '@/types';

type Profile = {
    id: number;
    name: string;
    config_dir: string;
    current: boolean;
    open_sessions: number;
    usage: Usage;
    login: Login;
};

type IndexProps = { profiles: Profile[] };

function RenameForm({ profile }: { profile: Profile }) {
    return (
        <Form
            action={`/profiles/${profile.id}`}
            method="put"
            options={{ preserveScroll: true }}
            className="flex min-w-0 flex-col gap-1"
        >
            {({ errors, processing }) => (
                <>
                    <Input
                        name="name"
                        defaultValue={profile.name}
                        required
                        autoComplete="off"
                        aria-label={`Name of ${profile.name}`}
                        aria-invalid={errors.name ? true : undefined}
                        disabled={processing}
                        className="h-8 max-w-56 font-medium"
                        onBlur={(event) => {
                            if (event.currentTarget.value.trim() !== profile.name) {
                                event.currentTarget.form?.requestSubmit();
                            }
                        }}
                    />
                    {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
                </>
            )}
        </Form>
    );
}

function AddForm() {
    return (
        <Form
            action="/profiles"
            method="post"
            resetOnSuccess
            options={{ preserveScroll: true }}
            className="flex flex-col gap-1"
        >
            {({ errors, processing }) => (
                <>
                    <div className="flex gap-2">
                        <Input
                            name="name"
                            required
                            autoComplete="off"
                            placeholder="work"
                            aria-label="Name of the new Profile"
                            aria-invalid={errors.name ? true : undefined}
                            disabled={processing}
                            className="max-w-56"
                        />
                        <Button type="submit" disabled={processing}>
                            Add Profile
                        </Button>
                    </div>
                    {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
                </>
            )}
        </Form>
    );
}

export default function Index({ profiles }: IndexProps) {
    const { loom } = usePage<SharedProps>().props;
    const [removing, setRemoving] = useState<Profile | null>(null);
    const removeButton = useRef<HTMLButtonElement | null>(null);

    return (
        <>
            <Head title="Profiles" />
            <PageHeader title="Profiles" />
            <PageBody>
                <Section
                    title="Profiles"
                    description="Each Profile is a Claude login with its own config dir, subscription and Usage limit. New Sessions start under the Current Profile, and a Session keeps its Profile for good."
                >
                    {profiles.length === 0 ? (
                        <Empty className="border">
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <UserRound />
                                </EmptyMedia>
                                <EmptyTitle>No Profiles yet</EmptyTitle>
                                <EmptyDescription>
                                    {loom.served
                                        ? 'Add a Profile and log it in to Claude to start work.'
                                        : 'Until you add one, Claude Code runs under whatever config dir Loom was started with.'}
                                </EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    ) : (
                        <ul className="divide-y rounded-xl border">
                            {profiles.map((profile) => (
                                <li key={profile.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                                        <RenameForm profile={profile} />
                                        <span
                                            className="truncate font-mono text-xs text-muted-foreground"
                                            title={profile.config_dir}
                                        >
                                            {profile.config_dir}
                                        </span>
                                        <span
                                            className={cn(
                                                'flex items-center gap-2 text-xs',
                                                profile.login.state === 'logged_out'
                                                    ? 'text-destructive'
                                                    : 'text-muted-foreground',
                                            )}
                                        >
                                            {loginSummary(profile.login)}
                                            {profile.login.state === 'logged_out' && (
                                                <Button size="xs" onClick={() => logIn(profile.id)}>
                                                    Log in
                                                </Button>
                                            )}
                                        </span>
                                    </div>
                                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                        {usageSummary(profile.usage)} · {plural(profile.open_sessions, 'open Session')}
                                    </span>
                                    {profile.current ? (
                                        <span className="w-16 shrink-0 text-center text-xs font-medium">Current</span>
                                    ) : (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="w-16 shrink-0"
                                            onClick={() =>
                                                router.put(
                                                    '/current-profile',
                                                    { profile_id: profile.id },
                                                    { preserveScroll: true },
                                                )
                                            }
                                        >
                                            Use
                                        </Button>
                                    )}
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={`Remove ${profile.name}`}
                                        onClick={(event) => {
                                            removeButton.current = event.currentTarget;
                                            setRemoving(profile);
                                        }}
                                    >
                                        <Trash2 />
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>

                <Section
                    title="Add a Profile"
                    description="A new Profile gets a config dir of its own. Log it in to Claude once it's added."
                >
                    <AddForm />
                    {!loom.served && (
                        <>
                            <p className="text-sm text-muted-foreground">
                                To adopt a config dir that is already logged in, or to copy another Profile's settings,
                                skills and plugins, run one of these where Loom is installed:
                            </p>
                            <pre className="overflow-x-auto rounded-xl border bg-muted/40 p-4 font-mono text-xs leading-6">
                                {
                                    "loom profile:add work --from personal   # …with personal's settings, skills and plugins\n"
                                }
                                {'loom profile:add personal --dir ~\\.claude # adopt a dir that is already logged in'}
                            </pre>
                        </>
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
                title={`Remove ${removing?.name ?? 'this Profile'}?`}
                description="Loom forgets the Profile. Its config dir, with its login and history, stays on disk."
                confirmLabel="Remove Profile"
                destructive
                returnFocusTo={removeButton}
                onConfirm={() => {
                    if (removing !== null) {
                        router.delete(`/profiles/${removing.id}`, { preserveScroll: true });
                    }
                }}
            />
        </>
    );
}
