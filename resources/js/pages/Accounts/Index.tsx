import { Form, Head, router } from '@inertiajs/react';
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
import type { Login, Usage } from '@/types';

type Account = {
    id: number;
    name: string;
    config_dir: string;
    current: boolean;
    open_sessions: number;
    usage: Usage;
    login: Login;
};

type IndexProps = { accounts: Account[] };

function RenameForm({ account }: { account: Account }) {
    return (
        <Form
            action={`/accounts/${account.id}`}
            method="put"
            options={{ preserveScroll: true }}
            className="flex min-w-0 flex-col gap-1"
        >
            {({ errors, processing }) => (
                <>
                    <Input
                        name="name"
                        defaultValue={account.name}
                        required
                        autoComplete="off"
                        aria-label={`Name of ${account.name}`}
                        aria-invalid={errors.name ? true : undefined}
                        disabled={processing}
                        className="h-8 max-w-56 font-medium"
                        onBlur={(event) => {
                            if (event.currentTarget.value.trim() !== account.name) {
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

export default function Index({ accounts }: IndexProps) {
    const [removing, setRemoving] = useState<Account | null>(null);
    const removeButton = useRef<HTMLButtonElement | null>(null);

    return (
        <>
            <Head title="Accounts" />
            <PageHeader title="Accounts" />
            <PageBody>
                <Section
                    title="Accounts"
                    description="Each Account is a Claude login with its own config dir, subscription and Usage limit. New Sessions start under the Current Account, and a Session keeps its Account for good."
                >
                    {accounts.length === 0 ? (
                        <Empty className="border">
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <UserRound />
                                </EmptyMedia>
                                <EmptyTitle>No Accounts yet</EmptyTitle>
                                <EmptyDescription>
                                    Until you add one, Claude Code runs under whatever config dir Loom was started with.
                                </EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    ) : (
                        <ul className="divide-y rounded-xl border">
                            {accounts.map((account) => (
                                <li key={account.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                                        <RenameForm account={account} />
                                        <span
                                            className="truncate font-mono text-xs text-muted-foreground"
                                            title={account.config_dir}
                                        >
                                            {account.config_dir}
                                        </span>
                                        <span
                                            className={cn(
                                                'flex items-center gap-2 text-xs',
                                                account.login.state === 'logged_out'
                                                    ? 'text-destructive'
                                                    : 'text-muted-foreground',
                                            )}
                                        >
                                            {loginSummary(account.login)}
                                            {account.login.state === 'logged_out' && (
                                                <Button size="xs" onClick={() => logIn(account.id)}>
                                                    Log in
                                                </Button>
                                            )}
                                        </span>
                                    </div>
                                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                        {usageSummary(account.usage)} · {plural(account.open_sessions, 'open Session')}
                                    </span>
                                    {account.current ? (
                                        <span className="w-16 shrink-0 text-center text-xs font-medium">Current</span>
                                    ) : (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="w-16 shrink-0"
                                            onClick={() =>
                                                router.put(
                                                    '/current-account',
                                                    { account_id: account.id },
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
                                        aria-label={`Remove ${account.name}`}
                                        onClick={(event) => {
                                            removeButton.current = event.currentTarget;
                                            setRemoving(account);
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
                    title="Add an Account"
                    description="Adding an Account happens in a terminal. Run one of these where Loom is installed; once it's added, you can log it in again from here."
                >
                    <pre className="overflow-x-auto rounded-xl border bg-muted/40 p-4 font-mono text-xs leading-6">
                        {'loom account:add work                   # a new config dir, then log in\n'}
                        {"loom account:add work --from personal   # …with personal's settings, skills and plugins\n"}
                        {'loom account:add personal --dir ~\\.claude # adopt a dir that is already logged in'}
                    </pre>
                </Section>
            </PageBody>

            <ConfirmDialog
                open={removing !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setRemoving(null);
                    }
                }}
                title={`Remove ${removing?.name ?? 'this Account'}?`}
                description="Loom forgets the Account. Its config dir, with its login and history, stays on disk."
                confirmLabel="Remove Account"
                destructive
                returnFocusTo={removeButton}
                onConfirm={() => {
                    if (removing !== null) {
                        router.delete(`/accounts/${removing.id}`, { preserveScroll: true });
                    }
                }}
            />
        </>
    );
}
