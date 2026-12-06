import { Form, Head, router } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { PageBody, PageHeader, Section } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type EditProps = { settings: { name: string; email: string; github_login: string | null } };

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-2">
            <Label htmlFor={id}>{label}</Label>
            {children}
            {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
    );
}

function Saved({ shown, children }: { shown: boolean; children: ReactNode }) {
    return (
        <p role="status" className="text-sm text-muted-foreground">
            {shown ? children : null}
        </p>
    );
}

/** The signed-in User's own settings, on a Served Loom. */
export default function Edit({ settings }: EditProps) {
    return (
        <>
            <Head title="Settings" />
            <PageHeader title="Settings" />
            <PageBody className="max-w-xl">
                <Section title="You" description="Other Users see your name. You sign in with your email.">
                    <Form
                        action="/settings"
                        method="put"
                        options={{ preserveScroll: true }}
                        className="flex flex-col gap-4 rounded-xl border p-4"
                    >
                        {({ errors, processing, recentlySuccessful }) => (
                            <>
                                <Field id="name" label="Name" error={errors.name}>
                                    <Input
                                        id="name"
                                        name="name"
                                        defaultValue={settings.name}
                                        required
                                        autoComplete="name"
                                        aria-invalid={errors.name ? true : undefined}
                                    />
                                </Field>
                                <Field id="email" label="Email" error={errors.email}>
                                    <Input
                                        id="email"
                                        name="email"
                                        type="email"
                                        defaultValue={settings.email}
                                        required
                                        autoComplete="username"
                                        aria-invalid={errors.email ? true : undefined}
                                    />
                                </Field>
                                <div className="flex items-center gap-3">
                                    <Button type="submit" disabled={processing}>
                                        Save
                                    </Button>
                                    <Saved shown={recentlySuccessful}>Saved.</Saved>
                                </div>
                            </>
                        )}
                    </Form>
                </Section>

                <Section title="Password" description="Changing your password signs you out everywhere else.">
                    <Form
                        action="/settings/password"
                        method="put"
                        options={{ preserveScroll: true }}
                        resetOnError
                        resetOnSuccess
                        className="flex flex-col gap-4 rounded-xl border p-4"
                    >
                        {({ errors, processing, recentlySuccessful }) => (
                            <>
                                <Field id="current_password" label="Current password" error={errors.current_password}>
                                    <Input
                                        id="current_password"
                                        name="current_password"
                                        type="password"
                                        required
                                        autoComplete="current-password"
                                        aria-invalid={errors.current_password ? true : undefined}
                                    />
                                </Field>
                                <Field id="password" label="New password" error={errors.password}>
                                    <Input
                                        id="password"
                                        name="password"
                                        type="password"
                                        required
                                        autoComplete="new-password"
                                        aria-invalid={errors.password ? true : undefined}
                                    />
                                </Field>
                                <Field
                                    id="password_confirmation"
                                    label="New password, again"
                                    error={errors.password_confirmation}
                                >
                                    <Input
                                        id="password_confirmation"
                                        name="password_confirmation"
                                        type="password"
                                        required
                                        autoComplete="new-password"
                                    />
                                </Field>
                                <div className="flex items-center gap-3">
                                    <Button type="submit" disabled={processing}>
                                        Change password
                                    </Button>
                                    <Saved shown={recentlySuccessful}>Password changed.</Saved>
                                </div>
                            </>
                        )}
                    </Form>
                </Section>

                <GitHubToken login={settings.github_login} />
            </PageBody>
        </>
    );
}

/** The token the User publishes to GitHub with. Loom shows whose it is, never the token itself. */
function GitHubToken({ login }: { login: string | null }) {
    return (
        <Section
            title="GitHub"
            description="What you push, open and merge on GitHub goes out with your own token. Loom never shows it again."
        >
            <Form
                action="/settings/github-token"
                method="put"
                options={{ preserveScroll: true }}
                resetOnError
                resetOnSuccess
                className="flex flex-col gap-4 rounded-xl border p-4"
            >
                {({ errors, processing, recentlySuccessful }) => (
                    <>
                        <p className="text-sm">
                            {login ? (
                                <>
                                    Your token belongs to <span className="font-medium">{login}</span>.
                                </>
                            ) : (
                                <span className="text-muted-foreground">You haven't set a GitHub token.</span>
                            )}
                        </p>
                        <Field
                            id="github_token"
                            label={login ? 'Replace it with a new token' : 'Token'}
                            error={errors.github_token}
                        >
                            <Input
                                id="github_token"
                                name="github_token"
                                type="password"
                                required
                                autoComplete="off"
                                spellCheck={false}
                                aria-invalid={errors.github_token ? true : undefined}
                            />
                        </Field>
                        <div className="flex items-center gap-3">
                            <Button type="submit" disabled={processing}>
                                {login ? 'Replace token' : 'Save token'}
                            </Button>
                            {login && (
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={processing}
                                    onClick={() => router.delete('/settings/github-token', { preserveScroll: true })}
                                >
                                    Remove token
                                </Button>
                            )}
                            <Saved shown={recentlySuccessful}>Saved.</Saved>
                        </div>
                    </>
                )}
            </Form>
        </Section>
    );
}
