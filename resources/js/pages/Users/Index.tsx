import { Form, Head, router } from '@inertiajs/react';
import { KeyRound, Trash2, Undo2, UsersRound } from 'lucide-react';
import { useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PageBody, PageHeader, Section } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

type User = { id: number; name: string; email: string; removed: boolean };

type IndexProps = { users: User[] };

function AddUserForm() {
    return (
        <Form
            action="/users"
            method="post"
            resetOnSuccess
            resetOnError={['password']}
            options={{ preserveScroll: true }}
            className="flex flex-col gap-4 rounded-xl border p-4"
        >
            {({ errors, processing }) => (
                <>
                    <div className="grid gap-4 sm:grid-cols-3">
                        <div className="flex flex-col gap-2">
                            <Label htmlFor="new-user-name">Name</Label>
                            <Input
                                id="new-user-name"
                                name="name"
                                autoComplete="off"
                                required
                                aria-invalid={errors.name ? true : undefined}
                            />
                            {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
                        </div>
                        <div className="flex flex-col gap-2">
                            <Label htmlFor="new-user-email">Email</Label>
                            <Input
                                id="new-user-email"
                                name="email"
                                type="email"
                                autoComplete="off"
                                required
                                aria-invalid={errors.email ? true : undefined}
                            />
                            {errors.email && <p className="text-sm text-destructive">{errors.email}</p>}
                        </div>
                        <div className="flex flex-col gap-2">
                            <Label htmlFor="new-user-password">Starting password</Label>
                            <Input
                                id="new-user-password"
                                name="password"
                                type="password"
                                autoComplete="new-password"
                                required
                                aria-invalid={errors.password ? true : undefined}
                            />
                            {errors.password && <p className="text-sm text-destructive">{errors.password}</p>}
                        </div>
                    </div>
                    <Button type="submit" className="self-end" disabled={processing}>
                        Add User
                    </Button>
                </>
            )}
        </Form>
    );
}

function PasswordResetDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
    return (
        <Dialog
            open={user !== null}
            onOpenChange={(open) => {
                if (!open) {
                    onClose();
                }
            }}
        >
            <DialogContent className="sm:max-w-sm">
                {user && (
                    <Form
                        action={`/users/${user.id}/password`}
                        method="put"
                        options={{ preserveScroll: true }}
                        onSuccess={onClose}
                        className="flex flex-col gap-4"
                    >
                        {({ errors, processing }) => (
                            <>
                                <DialogHeader>
                                    <DialogTitle>Reset {user.name}'s password</DialogTitle>
                                    <DialogDescription>
                                        Loom sends no email: tell {user.name} the new password yourself. They are signed
                                        out wherever they were signed in.
                                    </DialogDescription>
                                </DialogHeader>
                                <div className="flex flex-col gap-2">
                                    <Label htmlFor="reset-password">New password</Label>
                                    <Input
                                        id="reset-password"
                                        name="password"
                                        type="password"
                                        autoComplete="new-password"
                                        autoFocus
                                        required
                                        aria-invalid={errors.password ? true : undefined}
                                    />
                                    {errors.password && <p className="text-sm text-destructive">{errors.password}</p>}
                                </div>
                                <DialogFooter>
                                    <Button type="button" variant="outline" onClick={onClose}>
                                        Cancel
                                    </Button>
                                    <Button type="submit" disabled={processing}>
                                        Reset password
                                    </Button>
                                </DialogFooter>
                            </>
                        )}
                    </Form>
                )}
            </DialogContent>
        </Dialog>
    );
}

export default function Index({ users }: IndexProps) {
    const [removing, setRemoving] = useState<User | null>(null);
    const [resetting, setResetting] = useState<User | null>(null);
    const removeButton = useRef<HTMLButtonElement | null>(null);

    return (
        <>
            <Head title="Users" />
            <PageHeader title="Users" />
            <PageBody>
                <Section
                    title="Users"
                    description="Everyone who signs in to this Loom. Each User has their own Profiles, Chats and Efforts; every User sees every Project."
                >
                    {users.length === 0 ? (
                        <Empty className="border">
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <UsersRound />
                                </EmptyMedia>
                                <EmptyTitle>No other Users yet</EmptyTitle>
                                <EmptyDescription>Add a User below to bring a teammate in.</EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    ) : (
                        <ul className="divide-y rounded-xl border">
                            {users.map((user) => (
                                <li key={user.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                                    <div
                                        className={cn(
                                            'flex min-w-0 flex-1 flex-col gap-0.5',
                                            user.removed && 'text-muted-foreground',
                                        )}
                                    >
                                        <span className="truncate font-medium">{user.name}</span>
                                        <span className="truncate text-xs text-muted-foreground">{user.email}</span>
                                    </div>
                                    {user.removed ? (
                                        <>
                                            <span className="shrink-0 text-xs text-muted-foreground">Removed</span>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() =>
                                                    router.post(
                                                        `/users/${user.id}/restoration`,
                                                        {},
                                                        { preserveScroll: true },
                                                    )
                                                }
                                            >
                                                <Undo2 />
                                                Restore
                                            </Button>
                                        </>
                                    ) : (
                                        <>
                                            <Button variant="outline" size="sm" onClick={() => setResetting(user)}>
                                                <KeyRound />
                                                Reset password
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`Remove ${user.name}`}
                                                onClick={(event) => {
                                                    removeButton.current = event.currentTarget;
                                                    setRemoving(user);
                                                }}
                                            >
                                                <Trash2 />
                                            </Button>
                                        </>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>

                <Section
                    title="Add a User"
                    description="Give them a starting password, and tell them yourself: Loom sends no email."
                >
                    <AddUserForm />
                </Section>
            </PageBody>

            <PasswordResetDialog user={resetting} onClose={() => setResetting(null)} />

            <ConfirmDialog
                open={removing !== null}
                onOpenChange={(open) => {
                    if (!open) {
                        setRemoving(null);
                    }
                }}
                title={`Remove ${removing?.name ?? 'this User'}?`}
                description="They are signed out everywhere and can't sign in, and their running Claude Code processes stop. Their work stays as it is, and you can restore them later."
                confirmLabel="Remove User"
                destructive
                returnFocusTo={removeButton}
                onConfirm={() => {
                    if (removing !== null) {
                        router.delete(`/users/${removing.id}`, { preserveScroll: true });
                    }
                }}
            />
        </>
    );
}
