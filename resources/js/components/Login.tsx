import { Form, router, usePage } from '@inertiajs/react';
import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import type { Login, SharedAccount, SharedProps } from '@/types';

/** Starts logging Claude Code in under an Account. The login dialog follows it from there. */
export function logIn(accountId: number): void {
    router.post(`/accounts/${accountId}/login`, {}, { preserveScroll: true });
}

function letGo(accountId: number): void {
    router.delete(`/accounts/${accountId}/login`, { preserveScroll: true });
}

/** Who an Account is logged in as, for a line beside its name. */
export function loginSummary(login: Login): string {
    switch (login.state) {
        case 'logged_in':
            return [login.email ?? 'Logged in', login.plan === null ? null : `Claude ${capitalise(login.plan)}`]
                .filter((part) => part !== null)
                .join(' · ');
        case 'logged_out':
            return 'Logged out';
        case 'logging_in':
            return 'Logging in…';
        case 'unknown':
            return 'Checking login…';
    }
}

function capitalise(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Says when the Current Account is logged out, where the user can't miss it. */
export function LoginNotice() {
    const { accounts, login } = usePage<SharedProps>().props;
    const current = accounts?.find((account) => account.current);

    if (current === undefined) {
        if (accounts?.length || login?.state !== 'logged_out') {
            return null;
        }

        return (
            <section aria-label="Login" className="flex flex-col gap-1 rounded-md border bg-card px-2.5 py-2 text-xs">
                <p className="font-medium text-destructive">Claude Code isn’t logged in</p>
                <p className="text-muted-foreground">
                    Run <code className="font-mono">claude auth login</code> in a terminal, or add an Account to log in
                    from Loom.
                </p>
            </section>
        );
    }

    if (current.login.state !== 'logged_out') {
        return null;
    }

    return (
        <section aria-label="Login" className="flex flex-col gap-2 rounded-md border bg-card px-2.5 py-2 text-xs">
            <div className="flex flex-col gap-0.5">
                <p className="font-medium text-destructive">{current.name} is logged out</p>
                <p className="text-muted-foreground">Claude Code can’t work under it until you log in.</p>
            </div>
            <div>
                <Button size="xs" onClick={() => logIn(current.id)}>
                    Log in
                </Button>
            </div>
        </section>
    );
}

/**
 * Follows a login from Loom: opened by whichever Account starts logging in, wherever the user
 * started it, and open until the login is done or the user lets it go.
 */
export function LoginDialog() {
    const { accounts } = usePage<SharedProps>().props;
    const [shownId, setShownId] = useState<number | null>(null);
    const active = accounts?.find((account) => account.login.state === 'logging_in' || account.login.failure !== null);

    useEffect(() => {
        if (active !== undefined) {
            setShownId(active.id);
        }
    }, [active?.id]);

    const account = accounts?.find((candidate) => candidate.id === shownId) ?? null;

    const close = () => {
        if (account !== null && (account.login.state === 'logging_in' || account.login.failure !== null)) {
            letGo(account.id);
        }

        setShownId(null);
    };

    return (
        <Dialog open={account !== null} onOpenChange={(open) => !open && close()}>
            <DialogContent className="sm:max-w-md">
                {account !== null && <LoginSteps account={account} onClose={close} />}
            </DialogContent>
        </Dialog>
    );
}

function LoginSteps({ account, onClose }: { account: SharedAccount; onClose: () => void }) {
    const { login } = account;

    if (login.state === 'logged_in') {
        return (
            <>
                <DialogHeader>
                    <DialogTitle>Logged in to {account.name}</DialogTitle>
                    <DialogDescription>
                        {login.email === null ? 'Claude Code' : `Claude Code is logged in as ${login.email}`}. Send a
                        message to any Session that stopped for want of a login to carry on.
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button onClick={onClose}>Done</Button>
                </DialogFooter>
            </>
        );
    }

    if (login.failure !== null) {
        return (
            <>
                <DialogHeader>
                    <DialogTitle>Couldn’t log in to {account.name}</DialogTitle>
                    <DialogDescription className="text-destructive">{login.failure}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Close
                    </Button>
                    <Button onClick={() => logIn(account.id)}>Try again</Button>
                </DialogFooter>
            </>
        );
    }

    if (login.state !== 'logging_in') {
        return (
            <>
                <DialogHeader>
                    <DialogTitle>Logging in to {account.name}</DialogTitle>
                    <DialogDescription>Checking the login with Claude Code…</DialogDescription>
                </DialogHeader>
                <Spinner className="mx-auto" />
                <DialogFooter>
                    <Button variant="ghost" onClick={onClose}>
                        Close
                    </Button>
                </DialogFooter>
            </>
        );
    }

    return (
        <>
            <DialogHeader>
                <DialogTitle>Log in to {account.name}</DialogTitle>
                <DialogDescription>
                    Claude Code opened your browser to log in. Once you have, Loom carries on by itself.
                </DialogDescription>
            </DialogHeader>

            {login.url === null ? (
                <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner /> Starting Claude Code…
                </p>
            ) : (
                <>
                    <Button variant="outline" asChild className="self-start">
                        <a href={login.url} target="_blank" rel="noreferrer noopener">
                            Open the login page
                            <ExternalLink data-icon="inline-end" />
                        </a>
                    </Button>

                    <Form
                        action={`/accounts/${account.id}/login`}
                        method="put"
                        resetOnSuccess
                        options={{ preserveScroll: true }}
                        className="flex flex-col gap-2"
                    >
                        {({ errors, processing }) => (
                            <>
                                <Label htmlFor="login-code">If the page shows a code instead, paste it here</Label>
                                <div className="flex gap-2">
                                    <Input
                                        id="login-code"
                                        name="code"
                                        required
                                        autoComplete="off"
                                        spellCheck={false}
                                        aria-invalid={errors.code ? true : undefined}
                                        disabled={processing}
                                        className="font-mono"
                                    />
                                    <Button type="submit" variant="outline" disabled={processing}>
                                        Submit
                                    </Button>
                                </div>
                                {errors.code && <p className="text-sm text-destructive">{errors.code}</p>}
                            </>
                        )}
                    </Form>
                </>
            )}

            <DialogFooter>
                <Button variant="ghost" onClick={onClose}>
                    Cancel
                </Button>
            </DialogFooter>
        </>
    );
}
